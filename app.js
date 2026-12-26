(() => {
  const SUPABASE_URL = "https://ctdaqlfqtixvhgddqeus.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_V6URQQ0EEJMP5XTkIh7i3Q_wbe7SP1N";
  const $ = (selector) => document.querySelector(selector);
  const form = $("#audit-form");
  const input = $("#channel-input");
  const message = $("#form-message");
  $("#year").textContent = new Date().getFullYear();

  const validChannel = (value) =>
    /^@?[A-Za-z0-9._-]{2,}$/.test(value) ||
    /^https?:\/\/(www\.)?(youtube\.com|m\.youtube\.com)\//i.test(value);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return message.textContent = "Please enter a YouTube channel URL or @handle.";
    if (!validChannel(value)) return message.textContent = "That doesn't look like a valid YouTube channel URL or @handle.";

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = "Researching channel data from YouTube…";
    try {
      const response = await fetch("/api/channel-audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: value })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The channel audit failed.");

      const number = (value) => Number(value || 0).toLocaleString();
      const subs = result.stats.subscriberCountHidden
        ? "Hidden by channel owner"
        : number(result.stats.subscribers);
      const lines = [
        "CHANNEL AUDIT COMPLETE",
        result.channel.title,
        "Subscribers: " + subs,
        "Total channel views: " + number(result.stats.totalViews),
        "Uploaded videos: " + number(result.stats.videoCount),
        "Average views (latest " + result.recentVideos.length + " videos): " + number(result.stats.averageRecentViews),
        "Recent engagement rate: " + result.stats.recentEngagementRate + "%",
        "",
        "LATEST VIDEOS"
      ];
      if (result.recentVideos.length) {
        result.recentVideos.forEach((video, index) => {
          lines.push((index + 1) + ". " + video.title + " | " + number(video.views) + " views");
        });
      } else {
        lines.push("No recent public videos were returned.");
      }
      lines.push("", "Data source: " + result.source);
      message.textContent = lines.join("\n");
      const saved = await saveReport(result.channel.title, result.channel.id, "channel_audit", result);
      if (saved) message.textContent += "\n\n✓ Report saved to your account.";
    } catch (error) {
      message.textContent = error.message || "Audit failed. Please try again.";
    } finally {
      button.disabled = false;
    }
  });



  // Niche Researcher: directional demand and competition signals from public YouTube data.
  const nicheForm = $("#niche-form");
  const nicheMessage = $("#niche-message");
  const nicheResults = $("#niche-results");
  if (nicheForm) {
    nicheForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const niche = $("#niche-input").value.trim();
      const audience = $("#niche-audience").value.trim();
      const region = $("#niche-region").value;
      const days = Number($("#niche-days").value);
      if (niche.length < 2) {
        nicheMessage.textContent = "Enter a niche or topic with at least 2 characters.";
        return;
      }
      const button = nicheForm.querySelector('button[type="submit"]');
      button.disabled = true;
      nicheMessage.textContent = "Researching recent videos, creator competition and recurring subtopics…";
      nicheResults.replaceChildren();
      try {
        const response = await fetch("/api/niche-research", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ niche, audience, region, days })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Niche research failed.");
        const number = value => Number(value || 0).toLocaleString();
        const heading = label => {
          const h = document.createElement("h3");
          h.className = "niche-subtitle";
          h.textContent = label;
          nicheResults.append(h);
        };
        if (!result.sampleSize) {
          const empty = document.createElement("p");
          empty.className = "hint";
          empty.textContent = result.analysisNote || "No public video sample was found. Try a broader phrase.";
          nicheResults.append(empty);
          nicheMessage.textContent = "No matching sample found. Try a broader niche phrase or a longer window.";
          return;
        }
        const score = document.createElement("div");
        score.className = "niche-score";
        const scoreTitle = document.createElement("b");
        scoreTitle.textContent = "Opportunity signal: " + result.opportunityScore + "/100 · " + result.opportunityBand;
        const scoreNote = document.createElement("span");
        scoreNote.textContent = result.niche + " · " + result.sampleSize + " public videos · " + result.region + " · " + result.days + " days";
        score.append(scoreTitle, scoreNote);
        nicheResults.append(score);

        const metrics = [
          ["Median views", number(result.metrics.medianViews)],
          ["Median views/day", number(result.metrics.medianViewsPerDay)],
          ["Average engagement", result.metrics.averageEngagementRate + "%"],
          ["Creators sampled", number(result.metrics.activeCreators)],
          ["Smaller creator share", result.metrics.smallCreatorShare + "%"]
        ];
        const metricGrid = document.createElement("div");
        metricGrid.className = "niche-metrics";
        metrics.forEach(([label, value]) => {
          const card = document.createElement("article");
          card.className = "niche-metric";
          const strong = document.createElement("b");
          strong.textContent = value;
          const caption = document.createElement("span");
          caption.textContent = label;
          card.append(strong, caption);
          metricGrid.append(card);
        });
        nicheResults.append(metricGrid);

        heading("Recurring subtopics in the sample");
        if (result.subtopics.length) {
          const chips = document.createElement("div");
          chips.className = "niche-chips";
          result.subtopics.forEach(item => {
            const chip = document.createElement("span");
            chip.className = "opportunity-chip";
            chip.textContent = item.topic + " · " + item.mentions + " videos";
            chips.append(chip);
          });
          nicheResults.append(chips);
        } else {
          const note = document.createElement("p");
          note.className = "hint";
          note.textContent = "No repeated title terms appeared often enough in this sample.";
          nicheResults.append(note);
        }

        heading("Creators appearing in the sample");
        const creators = document.createElement("div");
        creators.className = "niche-creators";
        result.channels.forEach(channel => {
          const item = document.createElement("a");
          item.className = "niche-creator";
          item.href = channel.url;
          item.target = "_blank";
          item.rel = "noopener noreferrer";
          item.textContent = channel.title + " · " + (channel.hiddenSubscribers ? "Subscribers hidden" : number(channel.subscribers) + " subscribers");
          creators.append(item);
        });
        nicheResults.append(creators);

        heading("Top observed videos");
        const videos = document.createElement("div");
        videos.className = "niche-video-list";
        result.videos.slice(0, 8).forEach(video => {
          const item = document.createElement("article");
          item.className = "niche-video";
          const title = document.createElement("b");
          title.textContent = video.title;
          const meta = document.createElement("p");
          meta.textContent = video.channelTitle + " · " + number(video.views) + " views · " + number(video.viewsPerDay) + " views/day · " + video.engagementRate + "% engagement";
          const link = document.createElement("a");
          link.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.videoId);
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Watch video";
          item.append(title, meta, link);
          videos.append(item);
        });
        nicheResults.append(videos);

        heading("Research recommendations");
        const list = document.createElement("ol");
        result.recommendations.forEach(value => {
          const item = document.createElement("li");
          item.textContent = value;
          list.append(item);
        });
        nicheResults.append(list);
        const methodology = document.createElement("p");
        methodology.className = "hint";
        methodology.textContent = result.methodology;
        nicheResults.append(methodology);

        const saved = await saveReport("Niche research: " + result.niche, null, "niche_research", result);
        nicheMessage.textContent = "Niche research complete." + (saved ? " Report saved to your account." : " Sign in to save this report.");
      } catch (error) {
        nicheMessage.textContent = error.message || "Niche research failed. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }


  // Trend Hunter: compare public video search samples across two equal time windows.
  const trendForm = $("#trend-form");
  const trendMessage = $("#trend-message");
  const trendResults = $("#trend-results");
  if (trendForm) {
    trendForm.addEventListener("submit", async event => {
      event.preventDefault();
      const seed = $("#trend-seed").value.trim();
      const region = $("#trend-region").value;
      const windowDays = Number($("#trend-window").value);
      const button = trendForm.querySelector('button[type="submit"]');
      button.disabled = true;
      trendMessage.textContent = "Scanning recent and previous video windows, then comparing topic momentum…";
      trendResults.replaceChildren();
      try {
        const response = await fetch("/api/trend-hunter", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ seed, region, windowDays })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Trend scan failed.");
        const number = value => Number(value || 0).toLocaleString();
        const heading = label => {
          const h = document.createElement("h3");
          h.className = "trend-subtitle";
          h.textContent = label;
          trendResults.append(h);
        };
        const summary = document.createElement("div");
        summary.className = "trend-summary";
        summary.textContent = result.seed + " · " + result.region + " · " + result.windowDays +
          "-day comparison · " + result.currentSample + " recent / " + result.previousSample + " previous videos";
        trendResults.append(summary);
        if (!result.currentSample) {
          const empty = document.createElement("p");
          empty.className = "hint";
          empty.textContent = result.note || "No recent sample found.";
          trendResults.append(empty);
          trendMessage.textContent = "No matching recent videos found. Try a broader topic.";
          return;
        }
        heading("Topic momentum signals");
        if (result.trends.length) {
          const grid = document.createElement("div");
          grid.className = "trend-grid";
          result.trends.forEach(topic => {
            const card = document.createElement("article");
            card.className = "trend-card";
            const title = document.createElement("b");
            title.textContent = topic.topic;
            const status = document.createElement("span");
            status.className = "trend-status";
            status.textContent = topic.signal + " · " + topic.momentumScore + "/100";
            const meta = document.createElement("p");
            meta.textContent = topic.currentMentions + " recent mentions vs " + topic.previousMentions +
              " previous · " + (topic.mentionGrowthPercent > 0 ? "+" : "") + topic.mentionGrowthPercent +
              "% mentions · " + number(topic.medianViewsPerDay) + " median views/day";
            card.append(title, status, meta);
            grid.append(card);
          });
          trendResults.append(grid);
        } else {
          const empty = document.createElement("p");
          empty.className = "hint";
          empty.textContent = "Not enough repeated title terms to calculate topic momentum in this sample.";
          trendResults.append(empty);
        }
        heading("Recent videos worth inspecting");
        const videos = document.createElement("div");
        videos.className = "trend-videos";
        result.videos.slice(0, 8).forEach(video => {
          const card = document.createElement("article");
          card.className = "trend-video";
          const title = document.createElement("b");
          title.textContent = video.title;
          const meta = document.createElement("p");
          meta.textContent = video.channelTitle + " · " + number(video.views) + " views · " + number(video.viewsPerDay) + " views/day";
          const link = document.createElement("a");
          link.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.videoId);
          link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "Watch video";
          card.append(title, meta, link);
          videos.append(card);
        });
        trendResults.append(videos);
        heading("What to investigate next");
        const list = document.createElement("ol");
        result.recommendations.forEach(value => {
          const item = document.createElement("li"); item.textContent = value; list.append(item);
        });
        trendResults.append(list);
        const note = document.createElement("p");
        note.className = "hint"; note.textContent = result.methodology;
        trendResults.append(note);
        const saved = await saveReport("Trend scan: " + result.seed, null, "trend_hunter", result);
        await logAgentRun("Trend Hunter", { seed, region, windowDays }, {
          recentVideos: result.currentSample, previousVideos: result.previousSample, topicsFound: result.trends.length
        });
        trendMessage.textContent = "Trend scan complete." + (saved ? " Report saved to your account." : " Sign in to save this report.");
      } catch (error) {
        trendMessage.textContent = error.message || "Trend scan failed. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }

  // Competitor comparison uses the same protected server-side audit endpoint.
  const compareForm = $("#compare-form");
  const compareInput = $("#compare-input");
  const compareMessage = $("#compare-message");
  const compareResults = $("#compare-results");

  if (compareForm) {
    compareForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const channels = compareInput.value.split(/[\n,]/).map(value => value.trim()).filter(Boolean);
      if (channels.length < 2 || channels.length > 5) {
        compareMessage.textContent = "Enter between 2 and 5 channel URLs or @handles, one per line.";
        compareResults.replaceChildren();
        return;
      }
      if (channels.some(channel => !validChannel(channel))) {
        compareMessage.textContent = "One or more entries do not look like a valid YouTube channel URL or @handle.";
        compareResults.replaceChildren();
        return;
      }

      const button = compareForm.querySelector('button[type="submit"]');
      button.disabled = true;
      compareMessage.textContent = "Comparing channels using public YouTube data…";
      compareResults.replaceChildren();
      try {
        const responses = await Promise.all(channels.map(async channel => {
          const response = await fetch("/api/channel-audit", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ channel })
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Channel audit failed.");
          return result;
        }));

        const number = value => Number(value || 0).toLocaleString();
        const sorted = [...responses].sort((a, b) =>
          b.stats.averageRecentViews - a.stats.averageRecentViews
        );
        const winner = sorted[0];
        const summary = document.createElement("p");
        summary.className = "compare-summary";
        summary.textContent = "Highest average views in the latest 10 uploads: " +
          winner.channel.title + " (" + number(winner.stats.averageRecentViews) + " views).";
        compareResults.append(summary);

        const tableWrap = document.createElement("div");
        tableWrap.className = "compare-table-wrap";
        const table = document.createElement("table");
        table.className = "compare-table";
        const headings = ["Channel", "Subscribers", "Total views", "Videos", "Avg. recent views", "Engagement"];
        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        headings.forEach(label => {
          const th = document.createElement("th");
          th.textContent = label;
          headRow.append(th);
        });
        thead.append(headRow);
        const tbody = document.createElement("tbody");
        sorted.forEach(result => {
          const row = document.createElement("tr");
          const values = [
            result.channel.title,
            result.stats.subscriberCountHidden ? "Hidden" : number(result.stats.subscribers),
            number(result.stats.totalViews),
            number(result.stats.videoCount),
            number(result.stats.averageRecentViews),
            result.stats.recentEngagementRate + "%"
          ];
          values.forEach(value => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.append(cell);
          });
          tbody.append(row);
        });
        table.append(thead, tbody);
        tableWrap.append(table);
        compareResults.append(tableWrap);

        const note = document.createElement("p");
        note.className = "hint";
        note.textContent = "Comparison is based on public channel statistics and each channel's latest available uploads. Engagement rate is calculated from likes and comments divided by views. It is not a private YouTube Analytics metric.";
        compareResults.append(note);
        compareMessage.textContent = "Comparison complete. " + responses.length + " channels analyzed.";
        await logAgentRun("Competitor Analyst", { channels }, {
          channelsAnalyzed: responses.length,
          leadingChannel: winner.channel.title
        });
      } catch (error) {
        compareMessage.textContent = error.message || "Comparison failed. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }


  // Video Opportunity Finder: analyzes public recent uploads from 2-5 channels.
  const opportunityForm = $("#opportunity-form");
  const opportunityInput = $("#opportunity-input");
  const opportunityMessage = $("#opportunity-message");
  const opportunityResults = $("#opportunity-results");

  if (opportunityForm) {
    opportunityForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const channels = opportunityInput.value.split(/[\n,]/).map(value => value.trim()).filter(Boolean);
      if (channels.length < 2 || channels.length > 5) {
        opportunityMessage.textContent = "Enter between 2 and 5 channel URLs or @handles.";
        opportunityResults.replaceChildren();
        return;
      }
      if (channels.some(channel => !validChannel(channel))) {
        opportunityMessage.textContent = "One or more entries do not look like a valid YouTube channel URL or @handle.";
        opportunityResults.replaceChildren();
        return;
      }

      const button = opportunityForm.querySelector('button[type="submit"]');
      button.disabled = true;
      opportunityMessage.textContent = "Scanning recent uploads and comparing performance patterns…";
      opportunityResults.replaceChildren();
      try {
        const response = await fetch("/api/video-opportunities", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ channels })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Opportunity analysis failed.");

        const number = value => Number(value || 0).toLocaleString();
        const heading = (label) => {
          const h = document.createElement("h3");
          h.className = "opportunity-subtitle";
          h.textContent = label;
          opportunityResults.append(h);
        };
        const summary = document.createElement("p");
        summary.className = "opportunity-summary";
        summary.textContent = "Analyzed " + result.channels.reduce((sum, item) => sum + item.videosAnalyzed, 0) +
          " recent videos across " + result.channels.length + " channels. Found " + result.standoutVideos.length +
          " standout performers in this sample.";
        opportunityResults.append(summary);

        heading("Channel scan");
        const channelGrid = document.createElement("div");
        channelGrid.className = "opportunity-channel-grid";
        result.channels.forEach(item => {
          const card = document.createElement("article");
          card.className = "opportunity-mini-card";
          const title = document.createElement("b");
          title.textContent = item.channel.title;
          const meta = document.createElement("p");
          meta.textContent = item.videosAnalyzed + " videos analyzed · Median " + number(item.baselineViewsPerDay) + " views/day";
          card.append(title, meta);
          channelGrid.append(card);
        });
        opportunityResults.append(channelGrid);

        heading("Videos outperforming their channel baseline");
        if (!result.standoutVideos.length) {
          const empty = document.createElement("p");
          empty.className = "hint";
          empty.textContent = "No clear standouts found in this sample. Try channels with more recent uploads.";
          opportunityResults.append(empty);
        } else {
          const list = document.createElement("div");
          list.className = "opportunity-video-list";
          result.standoutVideos.slice(0, 10).forEach(video => {
            const item = document.createElement("article");
            item.className = "opportunity-video";
            const title = document.createElement("b");
            title.textContent = video.title;
            const meta = document.createElement("p");
            meta.textContent = video.channelTitle + " · " + number(video.views) + " total views · " +
              number(video.viewsPerDay) + " views/day · " + video.performanceIndex + "x channel baseline";
            const link = document.createElement("a");
            link.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.videoId);
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "Watch video";
            item.append(title, meta, link);
            list.append(item);
          });
          opportunityResults.append(list);
        }

        heading("Recurring topics and title patterns");
        const patternGrid = document.createElement("div");
        patternGrid.className = "opportunity-pattern-grid";
        (result.recurringTopics || []).forEach(topic => {
          const chip = document.createElement("span");
          chip.className = "opportunity-chip";
          chip.textContent = topic.topic + " · " + topic.mentions + " mentions";
          patternGrid.append(chip);
        });
        (result.titlePatterns || []).forEach(pattern => {
          const chip = document.createElement("span");
          chip.className = "opportunity-chip";
          chip.textContent = pattern.name + " · " + pattern.count;
          patternGrid.append(chip);
        });
        if (!patternGrid.childElementCount) {
          const empty = document.createElement("p");
          empty.className = "hint";
          empty.textContent = "Not enough repeated title patterns were found yet.";
          opportunityResults.append(empty);
        } else opportunityResults.append(patternGrid);

        heading("10 content ideas to test");
        const ideas = document.createElement("ol");
        ideas.className = "opportunity-ideas";
        result.ideas.forEach(idea => {
          const item = document.createElement("li");
          const title = document.createElement("b");
          title.textContent = idea.title;
          const detail = document.createElement("p");
          detail.textContent = idea.angle + " Research signal: " + idea.basedOn + ".";
          item.append(title, detail);
          ideas.append(item);
        });
        opportunityResults.append(ideas);

        const note = document.createElement("p");
        note.className = "hint";
        note.textContent = result.analysisNote;
        opportunityResults.append(note);
        const saved = await saveReport("Opportunity scan: " + result.channels.length + " channels", null, "video_opportunity", result);
        opportunityMessage.textContent = "Opportunity scan complete. Review the signals and choose ideas that fit your audience." +
          (saved ? " Report saved to your account." : " Sign in to save this report.");
      } catch (error) {
        opportunityMessage.textContent = error.message || "Opportunity analysis failed. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }


  // Title & Thumbnail Studio: template-led concepts with optional competitor research.
  const studioForm = $("#studio-form");
  const studioMessage = $("#studio-message");
  const studioResults = $("#studio-results");
  const numberForStudio = value => Number(value || 0).toLocaleString();
  function createScriptOutline({ topic, title, audience, format }) {
    const framing = {
      experiment: "Treat this as a fair test. Explain the rules, show the process and report the real outcome.",
      tutorial: "Teach one step at a time. Demonstrate each step and explain the common mistake to avoid.",
      review: "Set clear evaluation criteria, test each one and separate measured results from personal opinion.",
      story: "Build a timeline around the central question, with context, turning points and a grounded conclusion.",
      list: "Preview the list, explain each point with an example and make the most useful takeaway memorable."
    }[format] || "Explain the topic clearly with examples and a useful conclusion.";
    return {
      title,
      sections: [
        { heading: "Cold open", time: "0:00–0:20", copy: "Start with a striking but truthful moment related to " + topic + ". Show the result, problem or question. Promise what viewers will understand by the end. Avoid a long greeting.", visual: "The strongest real result, close-up or quick sequence that represents the video." },
        { heading: "Set the context", time: "0:20–1:00", copy: "Introduce " + topic + " in simple language for " + audience + ". Explain why it matters, what viewers often misunderstand and what this video will cover.", visual: "Presenter on camera, simple labels and a short context montage." },
        { heading: "The central question", time: "1:00–1:40", copy: "State the main question behind the title: “" + title + "”. Explain the criteria you will use to answer it. " + framing, visual: "On-screen question, checklist or comparison criteria." },
        { heading: "Main section 1: the basics", time: "1:40–3:00", copy: "Explain the first important idea. Use one concrete example, show the process and clarify any terms a beginner may not know.", visual: "Screen recording, demonstration, diagram or relevant original footage." },
        { heading: "Main section 2: evidence and detail", time: "3:00–4:30", copy: "Add the strongest evidence, comparison or story development. Address one likely objection and distinguish facts from assumptions.", visual: "Side-by-side comparison, source references, test footage or timeline." },
        { heading: "Main section 3: result or practical takeaway", time: "4:30–6:00", copy: "Show what the evidence means in practice. Explain what worked, what did not and who may benefit. Do not exaggerate the result.", visual: "Final result, summary graphic or step-by-step recap." },
        { heading: "Conclusion and CTA", time: "6:00–7:00", copy: "Answer the opening question directly. Recap the three most useful points, then ask one relevant question to invite comments and suggest a closely related next video.", visual: "Presenter delivers the conclusion, with a simple end screen pointing to the next video." }
      ]
    };
  }
  if (studioForm) {
    studioForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const topic = $("#studio-topic").value.trim();
      const audience = $("#studio-audience").value;
      const format = $("#studio-format").value;
      if (!topic) {
        studioMessage.textContent = "Enter a video topic first.";
        return;
      }
      const cleanTopic = topic.replace(/[.!?]+$/g, "");
      const lowerTopic = cleanTopic.charAt(0).toLowerCase() + cleanTopic.slice(1);
      const titleSets = {
        experiment: [
          "I Tried " + lowerTopic + "… Here's What Happened",
          "I Tested " + lowerTopic + " So You Don't Have To",
          "Can " + lowerTopic + " Actually Work?",
          "The " + cleanTopic + " Challenge: What I Learned",
          "I Gave Myself 7 Days to " + lowerTopic
        ],
        tutorial: [
          "How to " + lowerTopic + " (Beginner-Friendly Guide)",
          cleanTopic + ": The Simple Step-by-Step Method",
          "Stop Making These Mistakes With " + lowerTopic,
          "What I Wish I Knew Before " + lowerTopic,
          "The Easiest Way to Understand " + lowerTopic
        ],
        review: [
          "Is " + lowerTopic + " Really Worth It?",
          cleanTopic + " Tested: The Honest Results",
          "I Compared the Best Ways to " + lowerTopic,
          "Before You Try " + lowerTopic, "The Truth About " + cleanTopic
        ],
        story: [
          "The Untold Story Behind " + cleanTopic,
          "How " + cleanTopic + " Changed Everything",
          "What Really Happened With " + cleanTopic,
          "Inside the World of " + cleanTopic,
          "The Rise, the Struggle and the Lesson of " + cleanTopic
        ],
        list: [
          "7 Things You Should Know About " + cleanTopic,
          "5 Surprising Facts About " + cleanTopic,
          "The 10 Biggest " + cleanTopic + " Mistakes",
          "What Nobody Tells You About " + cleanTopic,
          "The Most Important Lessons About " + cleanTopic
        ]
      };
      let competitorResearch = null;
      const competitorText = $("#studio-competitors")?.value.trim() || "";
      if (competitorText) {
        const channels = competitorText.split(/[\\n,]/).map(value => value.trim()).filter(Boolean);
        if (channels.length < 2 || channels.length > 5 || channels.some(channel => !validChannel(channel))) {
          studioMessage.textContent = "For competitor inspiration, enter 2 to 5 valid YouTube channel URLs or @handles.";
          return;
        }
        studioMessage.textContent = "Scanning competitor videos and finding standout title patterns…";
        const response = await fetch("/api/video-opportunities", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ channels })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Competitor title research failed.");
        competitorResearch = data;
      }
      const inspiredTitles = competitorResearch ? [
        "I Tested " + cleanTopic + " After Seeing This Result",
        "The Truth About " + cleanTopic + " (What the Results Show)",
        "Can " + cleanTopic + " Really Beat the Alternatives?",
        "I Tried " + cleanTopic + " for 7 Days. Here's What Changed",
        "5 Things I Learned About " + cleanTopic,
        "Why " + cleanTopic + " Is Getting So Much Attention",
        cleanTopic + " vs the Reality: What Actually Works?",
        "I Investigated " + cleanTopic + " and Found Something Unexpected",
        "The Biggest Mistake People Make With " + cleanTopic,
        "What Happens When You Try " + cleanTopic + "?"
      ] : [];
      const titles = (competitorResearch ? inspiredTitles : titleSets[format].concat([
        "I Didn't Expect This From " + cleanTopic,
        cleanTopic + ": What Actually Matters?",
        "The Biggest Myth About " + cleanTopic,
        "A Beginner's Guide to " + cleanTopic,
        "I Investigated " + cleanTopic + " and Found This"
      ])).slice(0, 10);
      const hooks = [
        "Open with the most surprising result, then explain how you got there.",
        "Show the common assumption first, then challenge it with evidence.",
        "Create a clear before-and-after contrast viewers can understand instantly.",
        "Set one measurable question and reveal the answer progressively.",
        "Use a real example to make the topic feel practical and relatable."
      ];
      const visuals = [
        "A close-up of the main subject on one side, with a clear contrasting result on the other.",
        "A bold before-versus-after split screen with one unmistakable visual difference.",
        "A curious reaction from an original presenter beside the key object or result.",
        "A simple three-step visual story, with the final outcome made largest.",
        "A dramatic wide shot with one focal subject and uncluttered negative space."
      ];
      const overlays = ["I TRIED IT", "REAL RESULTS", "BEFORE vs AFTER", "WORTH IT?", "THE TRUTH", "7 DAYS LATER", "I WAS WRONG", "WHAT CHANGED?", "BEGINNER GUIDE", "TESTED"];
      const report = {
        topic: cleanTopic, audience, format,
        inspirationSource: competitorResearch ? "Competitor public-video research" : "Built-in creative templates",
        competitorSignals: competitorResearch ? {
          channels: competitorResearch.channels.map(item => item.channel.title),
          standoutVideos: competitorResearch.standoutVideos.slice(0, 8).map(video => ({
            title: video.title, channelTitle: video.channelTitle, views: video.views,
            performanceIndex: video.performanceIndex, videoId: video.videoId
          })),
          titlePatterns: competitorResearch.titlePatterns
        } : null,
        concepts: titles.map((title, index) => ({
          title,
          hook: hooks[index % hooks.length],
          thumbnailConcept: visuals[index % visuals.length],
          overlayText: overlays[index],
          imagePrompt: "Create a high-contrast 16:9 YouTube thumbnail about " + cleanTopic + ". Audience: " + audience + ". Visual direction: " + visuals[index % visuals.length] + " Use expressive but natural emotion, strong subject separation, clean background, cinematic lighting, readable composition, and no logos or watermarks. Leave clear negative space for short overlay text: '" + overlays[index] + "'."
        }))
      };
      studioResults.replaceChildren();
      const heading = document.createElement("h3");
      heading.className = "studio-subtitle";
      heading.textContent = "10 title and thumbnail directions";
      studioResults.append(heading);
      if (competitorResearch) {
        const signalHeading = document.createElement("h3");
        signalHeading.className = "studio-subtitle";
        signalHeading.textContent = "Competitor title signals used";
        studioResults.append(signalHeading);
        const signalNote = document.createElement("p");
        signalNote.className = "hint";
        signalNote.textContent = "Scanned " + competitorResearch.channels.reduce((sum, item) => sum + item.videosAnalyzed, 0) +
          " recent public videos across " + competitorResearch.channels.length +
          " channels. The titles below are research examples; your generated titles are original topic-based variations, not copied titles.";
        studioResults.append(signalNote);
        competitorResearch.standoutVideos.slice(0, 5).forEach(video => {
          const signal = document.createElement("p");
          signal.className = "studio-signal";
          const strong = document.createElement("b");
          strong.textContent = video.title;
          const detail = document.createElement("span");
          detail.textContent = " " + video.channelTitle + " · " + numberForStudio(video.views) + " views · " + video.performanceIndex + "x channel baseline";
          signal.append(strong, detail);
          const link = document.createElement("a");
          link.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.videoId);
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = " View video";
          signal.append(link);
          studioResults.append(signal);
        });
        if (!competitorResearch.standoutVideos.length) {
          const none = document.createElement("p");
          none.className = "hint";
          none.textContent = "No standout videos were found in this sample, so the studio used general title frameworks.";
          studioResults.append(none);
        }
      }
      report.concepts.forEach((concept, index) => {
        const card = document.createElement("article");
        card.className = "studio-card";
        const top = document.createElement("div");
        top.className = "studio-card-top";
        const number = document.createElement("span");
        number.className = "studio-number";
        number.textContent = String(index + 1).padStart(2, "0");
        const title = document.createElement("h3");
        title.textContent = concept.title;
        top.append(number, title);
        const hook = document.createElement("p");
        hook.innerHTML = "<b>Opening hook:</b> ";
        hook.append(document.createTextNode(concept.hook));
        const visual = document.createElement("p");
        visual.innerHTML = "<b>Thumbnail concept:</b> ";
        visual.append(document.createTextNode(concept.thumbnailConcept));
        const overlay = document.createElement("p");
        overlay.innerHTML = "<b>Overlay text:</b> ";
        const overlayTag = document.createElement("span");
        overlayTag.className = "studio-overlay";
        overlayTag.textContent = concept.overlayText;
        overlay.append(overlayTag);
        const promptDetails = document.createElement("details");
        const promptSummary = document.createElement("summary");
        promptSummary.textContent = "View image-generation prompt";
        const promptText = document.createElement("p");
        promptText.className = "studio-prompt";
        promptText.textContent = concept.imagePrompt;
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "studio-copy";
        copy.textContent = "Copy image prompt";
        copy.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(concept.imagePrompt);
            copy.textContent = "Copied";
          } catch {
            copy.textContent = "Select prompt to copy";
          }
        });
        promptDetails.append(promptSummary, promptText, copy);
        const scriptButton = document.createElement("button");
        scriptButton.type = "button";
        scriptButton.className = "studio-copy";
        scriptButton.textContent = "Build video script from this title";
        scriptButton.addEventListener("click", async () => {
          scriptButton.disabled = true;
          scriptButton.textContent = "Writing full script with AI…";
          studioMessage.textContent = "Generating your full narration. This can take a little while…";
          try {
            const { data: sessionData } = await client?.auth.getSession() || {};
            const accessToken = sessionData?.session?.access_token;
            if (!accessToken) throw new Error("Please sign in before generating an AI script.");
            const response = await fetch("/api/ai-scriptwriter", {
              method: "POST",
              headers: { "content-type": "application/json", "authorization": "Bearer " + accessToken },
              body: JSON.stringify({
                topic: cleanTopic,
                title: concept.title,
                audience,
                format,
                language: $("#studio-script-language")?.value || "English",
                duration: $("#studio-script-duration")?.value || "8"
              })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "AI script generation failed.");
            let scriptPanel = card.querySelector(".script-output");
            if (!scriptPanel) {
              scriptPanel = document.createElement("section");
              scriptPanel.className = "script-output";
              card.append(scriptPanel);
            }
            scriptPanel.replaceChildren();
            const scriptHeading = document.createElement("h4");
            scriptHeading.textContent = "AI-written video script";
            const scriptIntro = document.createElement("p");
            scriptIntro.className = "hint";
            scriptIntro.textContent = result.model + " · " + result.language + " · Approx. " + result.duration + " minutes. Verify factual claims and add your own examples before publishing.";
            const scriptText = document.createElement("pre");
            scriptText.className = "script-full-text";
            scriptText.style.whiteSpace = "pre-wrap";
            scriptText.textContent = result.script;
            const copyScript = document.createElement("button");
            copyScript.type = "button";
            copyScript.className = "studio-copy";
            copyScript.textContent = "Copy full script";
            copyScript.addEventListener("click", async () => {
              try {
                await navigator.clipboard.writeText(result.script);
                copyScript.textContent = "Copied";
              } catch {
                copyScript.textContent = "Select the script text to copy";
              }
            });
            scriptPanel.append(scriptHeading, scriptIntro, scriptText, copyScript);
            const savedScript = await saveReport("AI script: " + cleanTopic, null, "ai_script", {
              topic: cleanTopic, audience, format, selectedTitle: concept.title,
              language: result.language, duration: result.duration, model: result.model, script: result.script
            });
            studioMessage.textContent = "Full AI script generated." + (savedScript ? " Saved to your account." : "");
            scriptButton.textContent = "Regenerate AI script";
          } catch (error) {
            studioMessage.textContent = error.message || "AI script generation failed.";
            scriptButton.textContent = "Retry AI script";
          } finally {
            scriptButton.disabled = false;
          }
        });
        card.append(top, hook, visual, overlay, promptDetails, scriptButton);
        studioResults.append(card);
      });
      studioMessage.textContent = "Created 10 concept directions for " + audience +
        (competitorResearch ? " using competitor title-pattern research." : " using built-in creative templates.") +
        " These are creative starting points, not performance guarantees.";
      const saved = await saveReport("Title Studio: " + cleanTopic, null, "title_thumbnail_studio", report);
      if (saved) studioMessage.textContent += " Report saved to your account.";
    });
  }

  // AI SEO Analyzer: evaluates metadata and returns practical, non-guaranteed improvements.
  const seoForm = $("#seo-form");
  const seoMessage = $("#seo-message");
  const seoResults = $("#seo-results");
  if (seoForm) {
    seoForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = $("#seo-title").value.trim();
      const description = $("#seo-description").value.trim();
      const tags = $("#seo-tags").value.trim();
      const keyword = $("#seo-keyword").value.trim();
      if (!title || !description || !keyword) {
        seoMessage.textContent = "Enter a video title, description and primary keyword.";
        return;
      }
      const button = seoForm.querySelector('button[type="submit"]');
      button.disabled = true;
      seoMessage.textContent = "AI is reviewing your metadata and preparing SEO improvements…";
      seoResults.replaceChildren();
      try {
        const { data: sessionData } = await client?.auth.getSession() || {};
        const accessToken = sessionData?.session?.access_token;
        if (!accessToken) throw new Error("Please sign in before running the AI SEO Analyzer.");
        const response = await fetch("/api/seo-analyzer", {
          method: "POST",
          headers: { "content-type": "application/json", "authorization": "Bearer " + accessToken },
          body: JSON.stringify({ title, description, tags, keyword })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "SEO analysis failed.");
        const report = result.analysis;
        const score = document.createElement("p");
        score.className = "seo-score";
        score.textContent = "AI SEO review: " + report.score + "/100 · " + (report.verdict || "Optimization review");
        seoResults.append(score);
        const sections = [
          ["Overall assessment", report.assessment],
          ["Title improvements", report.titleFeedback],
          ["Description improvements", report.descriptionFeedback],
          ["Keyword strategy", report.keywordStrategy],
          ["Recommended tags", Array.isArray(report.recommendedTags) ? report.recommendedTags.join(", ") : report.recommendedTags],
          ["Suggested title", report.suggestedTitle],
          ["Improved description", report.improvedDescription],
          ["Priority actions", Array.isArray(report.priorityActions) ? report.priorityActions : []]
        ];
        sections.forEach(([label, value]) => {
          if (!value || (Array.isArray(value) && !value.length)) return;
          const block = document.createElement("article");
          block.className = "seo-result-card";
          const heading = document.createElement("h3");
          heading.textContent = label;
          block.append(heading);
          if (Array.isArray(value)) {
            const list = document.createElement("ol");
            value.forEach(entry => { const li = document.createElement("li"); li.textContent = entry; list.append(li); });
            block.append(list);
          } else {
            const paragraph = document.createElement("p");
            paragraph.textContent = value;
            block.append(paragraph);
          }
          if (label === "Suggested title" || label === "Improved description" || label === "Recommended tags") {
            const copy = document.createElement("button");
            copy.type = "button";
            copy.className = "studio-copy";
            copy.textContent = "Copy";
            copy.addEventListener("click", async () => {
              try { await navigator.clipboard.writeText(String(value)); copy.textContent = "Copied"; }
              catch { copy.textContent = "Select text to copy"; }
            });
            block.append(copy);
          }
          seoResults.append(block);
        });
        const note = document.createElement("p");
        note.className = "hint";
        note.textContent = "AI suggestions are editorial guidance, not a ranking guarantee. Search and recommendation systems consider many signals, and tags usually play a limited role.";
        seoResults.append(note);
        const saved = await saveReport("SEO analysis: " + title, null, "seo_analysis", { title, description, tags, keyword, analysis: report, model: result.model });
        seoMessage.textContent = "SEO analysis complete." + (saved ? " Report saved to your account." : "");
      } catch (error) {
        seoMessage.textContent = error.message || "SEO analysis failed. Please retry.";
      } finally {
        button.disabled = false;
      }
    });
  }




  // Growth Strategist: AI-generated channel experiments grounded in recent public uploads.
  const growthForm = $("#growth-form");
  const growthMessage = $("#growth-message");
  const growthResults = $("#growth-results");
  if (growthForm) {
    growthForm.addEventListener("submit", async event => {
      event.preventDefault();
      const channel = $("#growth-channel").value.trim();
      const goal = $("#growth-goal").value;
      const audience = $("#growth-audience").value.trim();
      const capacity = $("#growth-capacity").value;
      if (!channel || !(/^@?[A-Za-z0-9._-]{2,}$/.test(channel) || /^https?:\/\/(www\.)?(youtube\.com|m\.youtube\.com|youtu\.be)\//i.test(channel))) {
        growthMessage.textContent = "Paste a YouTube video link, channel link, or @handle.";
        return;
      }
      if (!client) {
        growthMessage.textContent = "Secure sign-in is still loading. Refresh the page and try again.";
        return;
      }
      let { data: sessionData } = await client.auth.getSession();
      let token = sessionData?.session?.access_token;
      if (!token) {
        const refreshed = await client.auth.refreshSession();
        token = refreshed.data?.session?.access_token || null;
      }
      if (!token) {
        growthMessage.textContent = "Your sign-in could not be refreshed. Please sign in again.";
        return;
      }
      const button = growthForm.querySelector('button[type="submit"]');
      button.disabled = true;
      growthMessage.textContent = /^https?:\/\//i.test(channel) && /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/|\/embed\/)/i.test(channel) ? "Auditing the selected video and reviewing its channel’s recent public uploads…" : "Reviewing recent channel performance and building a 30-day growth experiment plan…";
      growthResults.replaceChildren();
      try {
        const requestPlan = accessToken => fetch("/api/growth-strategist", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + accessToken },
          body: JSON.stringify({ channel, goal, audience, capacity })
        });
        let response = await requestPlan(token);
        if (response.status === 401) {
          const refreshed = await client.auth.refreshSession();
          const freshToken = refreshed.data?.session?.access_token;
          if (freshToken) response = await requestPlan(freshToken);
        }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Growth strategy failed.");
        const report = document.createElement("article");
        report.className = "growth-report";
        const heading = document.createElement("h3");
        heading.textContent = (result.selectedVideo ? "Video audit + channel growth strategy: " : "30-day growth strategy for ") + result.channel.title;
        const meta = document.createElement("p");
        meta.className = "hint";
        meta.textContent = (result.selectedVideo ? "Selected video: " + result.selectedVideo.title + " · " : "") + result.goalLabel + " · " + result.sampleSize + " recent public uploads reviewed · " + result.capacityLabel;
        const body = document.createElement("pre");
        body.textContent = result.strategy;
        report.append(heading, meta, body);
        growthResults.append(report);
        const saved = await saveReport("Growth strategy: " + result.channel.title, result.channel.id, "growth_strategy", {
          channel: result.channel, selectedVideo: result.selectedVideo || null, inputMode: result.inputMode, goal, audience, capacity, sampleSize: result.sampleSize,
          recentVideos: result.recentVideos, strategy: result.strategy, model: result.model,
          methodology: result.methodology, generatedAt: result.generatedAt
        });
        growthMessage.textContent = "Growth strategy complete." + (saved ? " Report saved to your account." : " Report generated. Sign in to save it.");
      } catch (error) {
        growthMessage.textContent = error.message || "Growth strategy failed. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }


  // Revenue Planner: monetization paths matched to public channel signals and creator stage.
  const revenueForm = $("#revenue-form");
  const revenueMessage = $("#revenue-message");
  const revenueResults = $("#revenue-results");
  if (revenueForm) {
    revenueForm.addEventListener("submit", async event => {
      event.preventDefault();
      const channel = $("#revenue-channel").value.trim();
      const niche = $("#revenue-niche").value.trim();
      const audience = $("#revenue-audience").value.trim();
      const market = $("#revenue-market").value;
      const stage = $("#revenue-stage").value;
      if (!channel || !(/^@?[A-Za-z0-9._-]{2,}$/.test(channel) || /^UC[A-Za-z0-9_-]{20,}$/.test(channel) || /^https?:\\/\\/(www\\.)?(youtube\\.com|m\\.youtube\\.com)\\//i.test(channel))) {
        revenueMessage.textContent = "Enter a valid YouTube channel URL, channel ID or @handle.";
        return;
      }
      if (!client) {
        revenueMessage.textContent = "Secure sign-in is still loading. Refresh the page and try again.";
        return;
      }
      let { data: sessionData } = await client.auth.getSession();
      let token = sessionData?.session?.access_token;
      if (!token) {
        const refreshed = await client.auth.refreshSession();
        token = refreshed.data?.session?.access_token || null;
      }
      if (!token) {
        revenueMessage.textContent = "Please sign in again before using Revenue Planner.";
        return;
      }
      const button = revenueForm.querySelector('button[type="submit"]');
      button.disabled = true;
      revenueMessage.textContent = "Reviewing the channel and matching monetization options to its content…";
      revenueResults.replaceChildren();
      try {
        const requestPlan = accessToken => fetch("/api/revenue-planner", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + accessToken, apikey: SUPABASE_PUBLISHABLE_KEY },
          body: JSON.stringify({ channel, niche, audience, market, stage })
        });
        let response = await requestPlan(token);
        if (response.status === 401) {
          const refreshed = await client.auth.refreshSession();
          const freshToken = refreshed.data?.session?.access_token;
          if (freshToken) response = await requestPlan(freshToken);
        }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Revenue plan generation failed.");
        const report = document.createElement("article");
        report.className = "revenue-report";
        const heading = document.createElement("h3");
        heading.textContent = "Monetization roadmap for " + result.channel.title;
        const meta = document.createElement("p");
        meta.className = "hint";
        meta.textContent = result.sampleSize + " recent public uploads reviewed · " + result.stageLabel + " · Audience market: " + result.marketLabel;
        const metrics = document.createElement("div");
        metrics.className = "revenue-metrics";
        [
          ["Subscribers", result.publicMetrics.subscribersHidden ? "Hidden" : Number(result.publicMetrics.subscribers || 0).toLocaleString()],
          ["Average recent views", Number(result.publicMetrics.averageRecentViews || 0).toLocaleString()],
          ["Recent engagement", result.publicMetrics.engagementRate + "%"]
        ].forEach(([label, value]) => {
          const item = document.createElement("div");
          item.className = "revenue-metric";
          const strong = document.createElement("b");
          strong.textContent = value;
          const caption = document.createElement("span");
          caption.textContent = label;
          item.append(strong, caption);
          metrics.append(item);
        });
        const body = document.createElement("pre");
        body.textContent = result.plan;
        report.append(heading, meta, metrics, body);
        revenueResults.append(report);
        const saved = await saveReport("Revenue plan: " + result.channel.title, result.channel.id, "revenue_plan", {
          channel: result.channel, niche, audience, market, stage, sampleSize: result.sampleSize,
          publicMetrics: result.publicMetrics, recentVideos: result.recentVideos, plan: result.plan,
          model: result.model, methodology: result.methodology, generatedAt: result.generatedAt
        });
        revenueMessage.textContent = "Revenue plan complete." + (saved ? " Report saved to your account." : " Sign in to save this report.");
      } catch (error) {
        revenueMessage.textContent = error.message || "Revenue plan failed. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }

  // Retention Analyst: AI-assisted script audit, not private retention measurement.
  const retentionForm = $("#retention-form");
  const retentionMessage = $("#retention-message");
  const retentionResults = $("#retention-results");
  if (retentionForm) {
    retentionForm.addEventListener("submit", async event => {
      event.preventDefault();
      const title = $("#retention-video-title").value.trim();
      const audience = $("#retention-audience").value.trim();
      const format = $("#retention-format").value;
      const duration = Number($("#retention-duration").value);
      const script = $("#retention-script").value.trim();
      const retentionNotes = $("#retention-notes").value.trim();
      if (script.length < 250) {
        retentionMessage.textContent = "Paste at least 250 characters of your script or transcript.";
        return;
      }
      if (!client) {
        retentionMessage.textContent = "Secure sign-in is still loading. Refresh the page and try again.";
        return;
      }
      let { data: sessionData } = await client.auth.getSession();
      let token = sessionData?.session?.access_token;
      if (!token) {
        const refreshed = await client.auth.refreshSession();
        token = refreshed.data?.session?.access_token || null;
      }
      if (!token) {
        retentionMessage.textContent = "Your sign-in could not be refreshed. Please sign in again.";
        return;
      }
      const button = retentionForm.querySelector('button[type="submit"]');
      button.disabled = true;
      retentionMessage.textContent = "Reviewing your opening, pacing, story structure and payoff…";
      retentionResults.replaceChildren();
      try {
        const requestAudit = accessToken => fetch("/api/retention-analyst", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + accessToken },
          body: JSON.stringify({ title, audience, format, duration, script, retentionNotes })
        });
        let response = await requestAudit(token);
        if (response.status === 401) {
          const refreshed = await client.auth.refreshSession();
          const freshToken = refreshed.data?.session?.access_token;
          if (freshToken) response = await requestAudit(freshToken);
        }
        const result = await response.json();
        if (!response.ok) {
          const diagnostic = result.diagnostic;
          const suffix = diagnostic ? " (HTTP " + diagnostic.httpStatus +
            (diagnostic.code ? ", " + diagnostic.code : "") +
            (diagnostic.message ? ": " + diagnostic.message : "") + ")" : "";
          throw new Error((result.error || "Retention audit failed.") + suffix);
        }
        const report = document.createElement("article");
        report.className = "retention-report";
        const heading = document.createElement("h3");
        heading.textContent = "Retention audit complete";
        const method = document.createElement("p");
        method.className = "hint";
        method.textContent = result.method + (result.analyticsProvided ? " · Your supplied Analytics notes were included." : " · No private Analytics data was supplied.");
        const body = document.createElement("pre");
        body.textContent = result.analysis;
        report.append(heading, method, body);
        retentionResults.append(report);
        const saved = await saveReport("Retention audit: " + (title || "Untitled video"), null, "retention_analyst", {
          title, audience, format, duration, script, retentionNotes,
          analysis: result.analysis, method: result.method, model: result.model
        });
        retentionMessage.textContent = "Retention audit complete." + (saved ? " Report saved to your account." : " Report could not be saved. Check your sign-in.");
      } catch (error) {
        retentionMessage.textContent = error.message || "Retention audit failed. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }

  const authMessage = $("#auth-message");
  const authForms = $("#auth-forms");
  const accountState = $("#account-state");
  const savedReports = $("#saved-reports");
  const reportsList = $("#reports-list");
  const reportsEmpty = $("#reports-empty");
  let client = null;

  async function saveReport(channelName, channelId, reportType, report) {
    if (!client) return false;
    const { data: sessionData } = await client.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) return false;
    const { data: savedRow, error } = await client.from("channel_reports").insert({
      user_id: user.id,
      channel_id: channelId || null,
      channel_name: channelName,
      report_type: reportType,
      data_source: reportType === "retention_analyst" ? "user_supplied_script_ai" : "youtube_public",
      report
    }).select("id").single();
    if (error) {
      console.error("Could not save report:", error.message);
      return false;
    }
    const agentLabels = {
      channel_audit: "Channel Auditor",
      niche_research: "Niche Researcher",
      trend_hunter: "Trend Hunter",
      retention_analyst: "Retention Analyst",
      growth_strategy: "Growth Strategist",
      video_opportunity: "Trend Hunter",
      ai_script: "Script Architect",
      title_thumbnail_studio: "Title & Thumbnail Studio",
      seo_analysis: "SEO Specialist"
    };
    try {
      await logAgentRun(agentLabels[reportType] || reportType.replaceAll("_", " "), {
        reportType, channelName, channelId: channelId || null
      }, { reportId: savedRow?.id || null });
      await loadReports(user);
    } catch (error) {
      console.error("Could not refresh workspace activity:", error);
    }
    return true;
  }

  async function logAgentRun(agentName, input = {}, output = {}) {
    if (!client) return false;
    const { data: sessionData } = await client.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) return false;
    const { error } = await client.from("agent_runs").insert({
      user_id: user.id,
      agent_name: String(agentName).slice(0, 100),
      status: "completed",
      input,
      output
    });
    if (error) {
      console.error("Could not log agent activity:", error.message);
      return false;
    }
    try { await loadAgentRuns(user); } catch (error) {
      console.error("Could not refresh agent activity:", error);
    }
    return true;
  }

  async function loadAgentRuns(user) {
    const [runsResult, countResult] = await Promise.all([
      client.from("agent_runs")
        .select("id, agent_name, status, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(12),
      client.from("agent_runs")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gte("created_at", new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).toISOString())
    ]);
    if (runsResult.error) throw runsResult.error;
    if (countResult.error) throw countResult.error;
    const list = document.getElementById("agent-activity-list");
    const empty = document.getElementById("agent-activity-empty");
    const count = document.getElementById("daily-agent-count");
    if (!list || !empty || !count) return;
    list.replaceChildren();
    empty.hidden = runsResult.data.length > 0;
    count.textContent = String(countResult.count || 0);
    runsResult.data.forEach(run => {
      const item = document.createElement("article");
      item.className = "agent-activity-item";
      const name = document.createElement("b");
      name.textContent = run.agent_name;
      const meta = document.createElement("span");
      meta.textContent = run.status + " · " + new Date(run.created_at).toLocaleString();
      item.append(name, meta);
      list.append(item);
    });
  }

  function showFormFeedback(id, text, isError = false) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("error-text", isError);
  }
  function showMessage(text, isError = false) {
    authMessage.textContent = text;
    authMessage.classList.toggle("error-text", isError);
  }
  function showSignedOut() {
    authForms.hidden = false;
    accountState.hidden = true;
    savedReports.hidden = true;
  }
  async function loadReports(user) {
    const { data, error } = await client.from("channel_reports")
      .select("id, channel_name, report_type, data_source, report, created_at")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(20);
    if (error) throw error;
    reportsList.replaceChildren();
    reportsEmpty.hidden = data.length > 0;
    data.forEach((report) => {
      const item = document.createElement("article");
      item.className = "saved-report";
      const title = document.createElement("b");
      title.textContent = report.channel_name;
      const meta = document.createElement("span");
      meta.textContent = report.report_type.replaceAll("_", " ") + " · " +
        report.data_source + " · " + new Date(report.created_at).toLocaleDateString();
      const details = document.createElement("details");
      details.className = "saved-report-details";
      const summary = document.createElement("summary");
      summary.textContent = "View report data";
      const preview = document.createElement("pre");
      preview.textContent = JSON.stringify(report.report, null, 2);
      details.append(summary, preview);
      item.append(title, meta, details);
      reportsList.append(item);
    });
  }
  async function updateSession(session) {
    if (!session) { showSignedOut(); return; }
    authForms.hidden = true;
    accountState.hidden = false;
    savedReports.hidden = false;
    $("#signed-in-email").textContent = session.user.email || "Account active";
    try {
      await Promise.all([loadReports(session.user), loadAgentRuns(session.user)]);
      showMessage("Signed in. Your saved reports and agent activity are loaded securely.");
    } catch (error) {
      showMessage("Signed in, but some workspace data could not be loaded: " + error.message, true);
    }
  }
  async function init() {
    if (!window.supabase?.createClient) {
      showMessage("Secure connection library did not load. Refresh and try again.", true);
      return;
    }
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data, error } = await client.auth.getSession();
    if (error) showMessage(error.message, true);
    await updateSession(data?.session || null);
    client.auth.onAuthStateChange((_event, session) => {
      // Defer Supabase calls until after its auth callback releases the internal lock.
      queueMicrotask(() => updateSession(session));
    });
  }
  $("#signup-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) { showFormFeedback("signup-feedback", "Secure connection is not ready. Refresh this page and retry.", true); return; }
    showFormFeedback("signup-feedback", "Creating account…");
    const submitButton = event.currentTarget.querySelector("button[type=submit]");
    submitButton.disabled = true;
    try {
      const { data, error } = await client.auth.signUp({
        email: $("#signup-email").value.trim(),
        password: $("#signup-password").value
      });
      if (error) {
        showFormFeedback("signup-feedback", error.message, true);
        showMessage(error.message, true);
      } else if (data.session) {
        await updateSession(data.session);
        showFormFeedback("signup-feedback", "Account created and signed in.");
      } else {
        showFormFeedback("signup-feedback", "Signup request sent. Check your inbox for a confirmation email. If the service reports an email rate limit, wait before trying again.");
      }
    } catch (error) {
      showFormFeedback("signup-feedback", error.message || "Signup failed. Please try later.", true);
    } finally {
      submitButton.disabled = false;
    }
  });
  $("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) { showFormFeedback("login-feedback", "Secure connection is not ready. Refresh this page and retry.", true); return; }
    showFormFeedback("login-feedback", "Signing in…");
    const submitButton = event.currentTarget.querySelector("button[type=submit]");
    submitButton.disabled = true;
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: $("#login-email").value.trim(),
        password: $("#login-password").value
      });
      if (error) {
        showFormFeedback("login-feedback", error.message, true);
        showMessage(error.message, true);
      } else {
        await updateSession(data.session);
        showFormFeedback("login-feedback", "Signed in successfully.");
      }
    } catch (error) {
      showFormFeedback("login-feedback", error.message || "Sign in failed. Please try later.", true);
    } finally {
      submitButton.disabled = false;
    }
  });
  $("#signout-button").addEventListener("click", async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) return showMessage(error.message, true);
    showSignedOut();
    showMessage("You have signed out.");
  });
  init();
})();