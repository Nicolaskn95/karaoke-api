import type { Music, SongVideo } from "../types";

const YOUTUBE_SEARCH_URL = "https://www.googleapis.com/youtube/v3/search";
const REQUEST_TIMEOUT_MS = 8000;
const MAX_VIDEOS = 5;

// Versões que não são a gravação original vão para o fim da lista
const NOT_ORIGINAL = /karaok[eê]|playback|cover|instrumental/i;

/**
 * Monta o texto da busca a partir do artista e do título
 */
export function buildQuery(music: Pick<Music, "artista" | "musica">): string {
  return (
    `${music.artista} ${music.musica}`
      // No YouTube, "-" exclui termos e "|" significa OU
      .replace(/(^|\s)-+|\|/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

// A API do YouTube devolve os títulos com entidades HTML
function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * Busca vídeos no YouTube. Cada chamada consome 1 das buscas diárias da cota.
 */
export async function searchVideos(query: string): Promise<SongVideo[]> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    throw new Error("YOUTUBE_API_KEY não configurada");
  }

  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    videoSyndicated: "true",
    regionCode: "BR",
    maxResults: "10",
    q: query,
  });

  const response = await fetch(`${YOUTUBE_SEARCH_URL}?${params}`, {
    headers: { "X-goog-api-key": apiKey },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const body: any = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const reason = body?.error?.errors?.[0]?.reason || body?.error?.message;
    throw new Error(`YouTube respondeu ${response.status}: ${reason || "sem detalhes"}`);
  }

  const videos: SongVideo[] = (body.items || [])
    .filter((item: any) => item.id?.videoId)
    .map((item: any) => ({
      videoId: item.id.videoId,
      title: decodeEntities(item.snippet?.title || ""),
      channel: decodeEntities(item.snippet?.channelTitle || ""),
    }));

  const isOriginal = (video: SongVideo) => !NOT_ORIGINAL.test(video.title);
  return [
    ...videos.filter(isOriginal),
    ...videos.filter((video) => !isOriginal(video)),
  ].slice(0, MAX_VIDEOS);
}
