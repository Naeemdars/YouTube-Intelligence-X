export async function onRequestPost({ request, env }) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": new URL(request.url).origin
  };

  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), { status, headers });

  if (!env.YOUTUBE_API_KEY) {
    return json({ error: "YouTube API key is not configured for this deployment." }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Please send a valid JSON request." }, 400);
  }

  const input = String(body.channel || "").trim();
  if (!input || input.length > 300) {
    return json({ error: "Enter a valid YouTube channel URL or @handle." }, 400);
  }

  let handle = "";
  let channelId = "";
  try {
    if (/^UC[A-Za-z0-9_-]{20,}$/.test(input)) {
      channelId = input;
    } else if (input.startsWith("@")) {
      handle = input.slice(1);
    } else if (/^https?:\/\//i.test(input)) {
      const url = new URL(input);
      if (!/(^|\.)youtube\.com$/i.test(url.hostname)) {
        return json({ error: "Please use a youtube.com channel URL." }, 400);
      }
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0] === "channel" && parts[1]) channelId = parts[1];
      else if (parts[0]?.startsWith("@")) handle = parts[0].slice(1);
      else if (parts[0] === "c" && parts[1]) handle = parts[1];
      else return json({ error: "Use a channel URL such as youtube.com/@handle or youtube.com/channel/UC..." }, 400);
    } else {
      handle = input.replace(/^@/, "");
    }
  } catch {
    return json({ error: "That channel URL is not valid." }, 400);
  }

  const api = async (resource, params) => {
    const url = new URL("https://www.googleapis.com/youtube/v3/" + resource);
    Object.entries({ ...params, key: env.YOUTUBE_API_KEY }).forEach(([key, value]) =>
      url.searchParams.set(key, String(value))
    );
    const response = await fetch(url);
    const data = await response.json();
    if (!response.ok) {
      const message = data?.error?.message || "YouTube API request failed.";
      throw new Error(message);
    }
    return data;
  };

  try {
    let channelData;
    if (channelId) {
      channelData = await api("channels", {
        part: "snippet,statistics,contentDetails",
        id: channelId
      });
    } else {
      channelData = await api("channels", {
        part: "snippet,statistics,contentDetails",
        forHandle: handle
      });
    }

    const channel = channelData.items?.[0];
    if (!channel) return json({ error: "Channel not found. Check the URL or @handle and try again." }, 404);

    const uploadsId = channel.contentDetails?.relatedPlaylists?.uploads;
    let videos = [];
    if (uploadsId) {
      const playlist = await api("playlistItems", {
        part: "snippet,contentDetails",
        playlistId: uploadsId,
        maxResults: 10
      });
      const ids = (playlist.items || [])
        .map(item => item.contentDetails?.videoId)
        .filter(Boolean);

      if (ids.length) {
        const videoData = await api("videos", {
          part: "snippet,statistics",
          id: ids.join(",")
        });
        videos = (videoData.items || []).map(video => ({
          title: video.snippet?.title || "Untitled video",
          publishedAt: video.snippet?.publishedAt || null,
          views: Number(video.statistics?.viewCount || 0),
          likes: Number(video.statistics?.likeCount || 0),
          comments: Number(video.statistics?.commentCount || 0),
          videoId: video.id
        }));
      }
    }

    const stats = channel.statistics || {};
    const totalViews = Number(stats.viewCount || 0);
    const subscribers = stats.hiddenSubscriberCount ? null : Number(stats.subscriberCount || 0);
    const videoCount = Number(stats.videoCount || 0);
    const averageRecentViews = videos.length
      ? Math.round(videos.reduce((sum, video) => sum + video.views, 0) / videos.length)
      : 0;
    const engagement = videos.length && averageRecentViews
      ? Number((videos.reduce((sum, video) => sum + video.likes + video.comments, 0) /
          videos.reduce((sum, video) => sum + video.views, 0) * 100).toFixed(2))
      : 0;

    return json({
      channel: {
        id: channel.id,
        title: channel.snippet?.title || "YouTube channel",
        description: channel.snippet?.description || "",
        country: channel.snippet?.country || null,
        publishedAt: channel.snippet?.publishedAt || null,
        thumbnail: channel.snippet?.thumbnails?.high?.url || channel.snippet?.thumbnails?.default?.url || null,
        url: "https://www.youtube.com/channel/" + channel.id
      },
      stats: {
        subscribers,
        subscriberCountHidden: Boolean(stats.hiddenSubscriberCount),
        totalViews,
        videoCount,
        averageRecentViews,
        recentEngagementRate: engagement
      },
      recentVideos: videos,
      source: "YouTube Data API v3",
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    return json({ error: error.message || "Could not complete the channel audit." }, 502);
  }
}

export async function onRequestOptions({ request }) {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": new URL(request.url).origin,
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type"
    }
  });
}
