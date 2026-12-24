import type { Request, Response } from "express";
import mongoose from "mongoose";
import { buildQuery, searchVideos } from "../services/youtube";
import { safeDecode } from "./musics";
import type { Music, SongVideo } from "../types";

// A política do YouTube limita o armazenamento a 30 dias
const CACHE_TTL_SECONDS = 29 * 24 * 60 * 60;

interface VideoCacheEntry {
  _id: string; // texto da busca em minúsculas
  videos: SongVideo[];
  fetchedAt: Date;
}

const videoCache = () =>
  mongoose.connection.collection<VideoCacheEntry>("videos");

// Buscas em andamento, para pedidos simultâneos não gastarem cota em dobro
const pendingSearches = new Map<string, Promise<SongVideo[]>>();

export async function ensureVideoCacheIndex() {
  await videoCache().createIndex(
    { fetchedAt: 1 },
    { expireAfterSeconds: CACHE_TTL_SECONDS }
  );
}

async function findVideos(query: string): Promise<SongVideo[]> {
  const cacheKey = query.toLowerCase();

  const cached = await videoCache().findOne({ _id: cacheKey });
  if (cached) return cached.videos;

  const pending = pendingSearches.get(cacheKey);
  if (pending) return pending;

  const search = (async () => {
    const videos = await searchVideos(query);
    await videoCache().updateOne(
      { _id: cacheKey },
      { $set: { videos, fetchedAt: new Date() } },
      { upsert: true }
    );
    return videos;
  })().finally(() => pendingSearches.delete(cacheKey));

  pendingSearches.set(cacheKey, search);
  return search;
}

export async function getMusicVideo(req: Request, res: Response) {
  try {
    const music = await mongoose.connection
      .collection<Music>("musics")
      .findOne({ id: req.params.id });

    if (!music) {
      return res.status(404).json({ error: "Música não encontrada" });
    }

    const query = buildQuery({
      artista: safeDecode(music.artista),
      musica: safeDecode(music.musica),
    });
    const videos = await findVideos(query);
    res.status(200).json({ videos });
  } catch (error) {
    console.error("Erro ao buscar vídeo:", (error as Error).message);
    res.status(503).json({ error: "Busca de vídeos indisponível" });
  }
}
