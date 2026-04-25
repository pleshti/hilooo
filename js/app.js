const matchList = document.getElementById("matchList");
const statusEl = document.getElementById("status");
const refreshButton = document.getElementById("refreshButton");
const playerFrame = document.getElementById("playerFrame");
const viewerTitle = document.getElementById("viewerTitle");

let currentActiveButton = null;

function setStatus(text) {
  statusEl.textContent = text;
}

function selectMatch(match, buttonEl) {
  if (!match.iframeUrl) {
    viewerTitle.textContent = `${match.title || "Match"} (Not live yet)`;
    playerFrame.removeAttribute("src");
    return;
  }

  viewerTitle.textContent = match.title || "Match";
  playerFrame.src = match.iframeUrl;

  if (currentActiveButton) {
    currentActiveButton.classList.remove("active");
  }
  currentActiveButton = buttonEl;
  currentActiveButton.classList.add("active");
}

function createMatchItem(match) {
  const li = document.createElement("li");
  li.className = "match-item";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = `${match.title || "Match"}${match.isLive ? " [LIVE]" : ""}`;
  if (!match.isLive || !match.iframeUrl) {
    btn.classList.add("not-live");
  }

  const small = document.createElement("div");
  small.className = "small";
  small.textContent = [match.time, match.status, match.league, match.channel]
    .filter(Boolean)
    .join(" | ");

  btn.addEventListener("click", () => selectMatch(match, btn));

  li.appendChild(btn);
  li.appendChild(small);
  return li;
}

async function loadMatches() {
  setStatus("Loading matches...");
  matchList.innerHTML = "";
  playerFrame.removeAttribute("src");
  viewerTitle.textContent = "No match selected";
  currentActiveButton = null;

  try {
    const response = await fetch("/api/matches");
    if (!response.ok) {
      throw new Error(`Server responded ${response.status}`);
    }

    const data = await response.json();
    const matches = (Array.isArray(data.matches) ? data.matches : []).filter((match) => {
      const title = (match?.title || "").trim().toLowerCase();
      return Boolean(title) && title !== "match";
    });

    if (!matches.length) {
      setStatus("No matches were found.");
      return;
    }

    matches.sort((a, b) => Number(Boolean(b.isLive)) - Number(Boolean(a.isLive)));

    matches.forEach((match) => {
      matchList.appendChild(createMatchItem(match));
    });

    const liveCount = matches.filter((m) => m.isLive && m.iframeUrl).length;
    setStatus(`Loaded ${matches.length} matches (${liveCount} live with player).`);
  } catch (error) {
    setStatus(`Failed to load: ${error.message}`);
  }
}

refreshButton.addEventListener("click", loadMatches);
loadMatches();
setInterval(loadMatches, 60000);
