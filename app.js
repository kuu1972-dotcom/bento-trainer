const APP_VERSION = "25";
const MENU_DATA_PATH = `data/menu.json?v=${APP_VERSION}`;
const CACHE_READY_MESSAGE = "\u97f3\u58f0\u3092\u805e\u3044\u3066\u5546\u54c1\u3092\u9078\u3093\u3067\u304f\u3060\u3055\u3044\u3002";
const CHOICE_COUNT = 3;
const AUTO_NEXT_DELAY_MS = 1200;
const SCORE_STORAGE_KEY = "bentoTrainerScoresV1";
const RECENT_ANSWER_LIMIT = 8;
const CATEGORY_SHARES = { bento: 70, okazu: 15, side: 10, event: 5 };
const NEW_BENTO_SHARE = 0.4;

const FALLBACK_MENU_ITEMS = [
  {
    id: "hm_2181",
    name: "\u5f97\u5929\u4e3c",
    image: "images/hm_2181.jpg",
    voices: ["sounds/hm_2181.wav", "sounds/hm_2181_order.wav"]
  },
  {
    id: "hm_2317",
    name: "\u306e\u308a\u5f01\u5f53",
    image: "images/hm_2317.jpg",
    voices: ["sounds/hm_2317.wav", "sounds/hm_2317_order.wav"]
  },
  {
    id: "hm_2237",
    name: "4\u30b3\u5165\u308a\u304b\u3089\u63da\u5f01\u5f53",
    image: "images/hm_2237.jpg",
    voices: ["sounds/hm_2237.wav", "sounds/hm_2237_order.wav"]
  },
  {
    id: "hm_2343",
    name: "\u30c1\u30ad\u30f3\u5357\u86ee\u5f01\u5f53",
    image: "images/hm_2343.jpg",
    voices: ["sounds/hm_2343.wav", "sounds/hm_2343_order.wav"]
  },
  {
    id: "hm_2312",
    name: "\u6c96\u7e04\u3061\u3083\u3093\u307d\u3093",
    image: "images/hm_2312.jpg",
    voices: ["sounds/hm_2312.wav", "sounds/hm_2312_order.wav"]
  }
];

const appState = {
  menuItems: [],
  scores: {},
  session: {
    correct: 0,
    total: 0
  },
  currentQuestion: null,
  answerLocked: false,
  audio: null,
  autoPlayEnabled: false,
  nextQuestionTimer: null,
  recentAnswerIds: []
};

const elements = {
  playButton: document.querySelector("#playButton"),
  nextButton: document.querySelector("#nextButton"),
  audioStatus: document.querySelector("#audioStatus"),
  offlineStatus: document.querySelector("#offlineStatus"),
  versionLabel: document.querySelector("#versionLabel"),
  sessionScore: document.querySelector("#sessionScore"),
  accuracyScore: document.querySelector("#accuracyScore"),
  choices: document.querySelector("#choices")
};

document.addEventListener("DOMContentLoaded", initializeApp);

async function initializeApp() {
  renderVersionLabel();
  renderSessionScore();
  updateOfflineStatus("\u30aa\u30d5\u30e9\u30a4\u30f3\u6e96\u5099\u3092\u78ba\u8a8d\u4e2d...");
  registerServiceWorker();

  try {
    appState.menuItems = await loadMenuItems();
    appState.scores = loadScores();
    startNewQuestion();
  } catch (error) {
    setAudioStatus("\u30c7\u30fc\u30bf\u3092\u8aad\u307f\u8fbc\u3081\u307e\u305b\u3093\u3067\u3057\u305f\u3002\u30d5\u30a1\u30a4\u30eb\u69cb\u6210\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044\u3002");
    elements.playButton.disabled = true;
    console.error(error);
  }

  elements.playButton.addEventListener("click", playCurrentAudio);
  elements.nextButton.addEventListener("click", () => startNewQuestion());
}

function renderVersionLabel() {
  if (elements.versionLabel) {
    elements.versionLabel.textContent = `v${APP_VERSION}`;
  }
}

async function loadMenuItems() {
  let menuItems = [];

  if (window.location.protocol !== "file:") {
    try {
      const response = await fetch(MENU_DATA_PATH, { cache: "no-cache" });

      if (!response.ok) {
        throw new Error(`menu.json load failed: ${response.status}`);
      }

      menuItems = await response.json();
    } catch (error) {
      console.warn("menu.json fetch failed. fallback menu will be used.", error);
    }
  }

  if (!isUsableMenu(menuItems)) {
    menuItems = loadEmbeddedMenuItems();
  }

  if (!isUsableMenu(menuItems)) {
    console.warn("menu data is not usable. fallback menu will be used.");
    menuItems = FALLBACK_MENU_ITEMS;
    setAudioStatus("\u30e1\u30cb\u30e5\u30fc\u30c7\u30fc\u30bf\u306b\u554f\u984c\u304c\u3042\u308b\u305f\u3081\u3001\u4ee3\u8868\u30e1\u30cb\u30e5\u30fc\u3067\u7df4\u7fd2\u3057\u307e\u3059\u3002");
  }

  const normalizedItems = menuItems.map(normalizeMenuItem).filter(Boolean);

  if (normalizedItems.length < CHOICE_COUNT) {
    throw new Error(`menu data needs at least ${CHOICE_COUNT} usable items.`);
  }

  return normalizedItems;
}

function loadEmbeddedMenuItems() {
  if (!Array.isArray(window.BENTO_MENU_ITEMS)) {
    return [];
  }

  return window.BENTO_MENU_ITEMS.map((item) => ({ ...item }));
}

function isUsableMenu(menuItems) {
  return Array.isArray(menuItems) && menuItems.filter(normalizeMenuItem).length >= CHOICE_COUNT;
}

function normalizeMenuItem(item) {
  if (!item || typeof item !== "object") {
    return null;
  }

  const voices = Array.isArray(item.voices) ? item.voices.filter(Boolean) : [];

  if (!item.id || !item.name || !item.image || voices.length === 0) {
    return null;
  }

  return {
    ...item,
    name: cleanDisplayName(item.name, item.id),
    category: Object.keys(CATEGORY_SHARES).includes(item.category) ? item.category : "bento",
    is_new: item.is_new === true,
    voices
  };
}

function cleanDisplayName(name, itemId) {
  const text = String(name).trim();
  const looksBroken = /[\u7e3a\u7e67\u87a2\u8b41\u8c55\u9a65\ufffd]/.test(text);

  if (!text || looksBroken) {
    return itemId.replace(/^hm_/, "\u5546\u54c1 ");
  }

  return text;
}

function startNewQuestion(options = {}) {
  const shouldAutoPlay = Boolean(options.autoPlay);
  clearNextQuestionTimer();
  stopCurrentAudio();
  appState.answerLocked = false;
  appState.currentQuestion = createRandomQuestion(appState.menuItems);
  recordQuestionShown(appState.currentQuestion.answer.id);
  rememberRecentAnswer(appState.currentQuestion.answer.id);
  prepareAudio(appState.currentQuestion.answer);
  renderChoices(appState.currentQuestion.choices);
  elements.nextButton.hidden = true;
  elements.playButton.disabled = false;
  setAudioStatus(CACHE_READY_MESSAGE);

  if (shouldAutoPlay) {
    playCurrentAudio();
  }
}

function createRandomQuestion(menuItems) {
  const answer = pickWeightedAnswer(menuItems);
  const otherItems = menuItems.filter((item) => item.id !== answer.id);
  const sameCategory = otherItems.filter((item) => item.category === answer.category);
  const otherCategories = otherItems.filter((item) => item.category !== answer.category);
  const wrongChoices = [...shuffleArray(sameCategory), ...shuffleArray(otherCategories)]
    .slice(0, CHOICE_COUNT - 1);

  return {
    answer,
    choices: shuffleArray([answer, ...wrongChoices])
  };
}

function prepareAudio(answerItem) {
  const voicePath = pickRandomItem(answerItem.voices);
  const audioSource = `${voicePath}?v=${APP_VERSION}`;
  appState.audio = new Audio(audioSource);
  appState.audio.preload = "auto";

  appState.audio.addEventListener("play", () => setAudioStatus("\u518d\u751f\u4e2d..."));
  appState.audio.addEventListener("ended", () => setAudioStatus(CACHE_READY_MESSAGE));
  appState.audio.addEventListener("error", () => {
    setAudioStatus("\u97f3\u58f0\u3092\u518d\u751f\u3067\u304d\u307e\u305b\u3093\u3002sounds/ \u306e\u97f3\u58f0\u30d5\u30a1\u30a4\u30eb\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044\u3002");
  });
}

async function playCurrentAudio() {
  if (!appState.audio) {
    return;
  }

  try {
    appState.autoPlayEnabled = true;
    appState.audio.currentTime = 0;
    await appState.audio.play();
  } catch (error) {
    setAudioStatus("\u518d\u751f\u3067\u304d\u307e\u305b\u3093\u3067\u3057\u305f\u3002\u3082\u3046\u4e00\u5ea6\u30dc\u30bf\u30f3\u3092\u62bc\u3057\u3066\u304f\u3060\u3055\u3044\u3002");
    console.error(error);
  }
}

function renderChoices(choices) {
  elements.choices.innerHTML = "";

  choices.forEach((item) => {
    const button = document.createElement("button");
    button.className = "choice-card";
    button.type = "button";
    button.dataset.itemId = item.id;
    button.addEventListener("click", () => handleChoice(item, button));

    const image = document.createElement("img");
    image.className = "choice-image";
    image.src = item.image;
    image.alt = item.name;
    image.loading = "eager";
    image.addEventListener("error", () => useImageFallback(image));

    const imageWrap = document.createElement("span");
    imageWrap.className = "choice-image-wrap";
    imageWrap.appendChild(image);

    const name = document.createElement("span");
    name.className = "choice-name";
    name.textContent = item.name;

    button.append(imageWrap, name);
    elements.choices.appendChild(button);
  });
}

function handleChoice(selectedItem, selectedButton) {
  if (appState.answerLocked) {
    return;
  }

  appState.answerLocked = true;
  const isCorrect = selectedItem.id === appState.currentQuestion.answer.id;

  selectedButton.classList.add(isCorrect ? "correct" : "incorrect");
  recordSessionResult(isCorrect);

  if (isCorrect) {
    recordAnswerResult(appState.currentQuestion.answer.id, true);
    disableChoices();
    showCorrectResult();
    appState.nextQuestionTimer = window.setTimeout(() => {
      startNewQuestion({ autoPlay: appState.autoPlayEnabled });
    }, AUTO_NEXT_DELAY_MS);
    return;
  }

  recordAnswerResult(appState.currentQuestion.answer.id, false);
  selectedButton.disabled = true;
  appState.answerLocked = false;
  showIncorrectResult();
  playCurrentAudio();
}

function recordSessionResult(isCorrect) {
  appState.session.total += 1;

  if (isCorrect) {
    appState.session.correct += 1;
  }

  renderSessionScore();
}

function renderSessionScore() {
  if (!elements.sessionScore || !elements.accuracyScore) {
    return;
  }

  const { correct, total } = appState.session;
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : null;
  elements.sessionScore.textContent = `\u6b63\u89e3 ${correct} / ${total}`;
  elements.accuracyScore.textContent = `\u6b63\u7b54\u7387 ${accuracy === null ? "--" : accuracy}%`;
}

function disableChoices() {
  elements.choices.querySelectorAll(".choice-card").forEach((button) => {
    button.disabled = true;
  });
}

function showCorrectResult() {
  elements.nextButton.hidden = true;
  setAudioStatus("\u6b63\u89e3\u3067\u3059\u3002\u6b21\u306e\u554f\u984c\u3078\u9032\u307f\u307e\u3059\u3002");
}

function showIncorrectResult() {
  elements.nextButton.hidden = true;
  setAudioStatus("\u4e0d\u6b63\u89e3\u3067\u3059\u3002\u3082\u3046\u4e00\u5ea6\u805e\u3044\u3066\u9078\u3093\u3067\u304f\u3060\u3055\u3044\u3002");
}

function setAudioStatus(message) {
  elements.audioStatus.textContent = message;
}

function stopCurrentAudio() {
  if (!appState.audio) {
    return;
  }

  appState.audio.pause();
  appState.audio.currentTime = 0;
}

function clearNextQuestionTimer() {
  if (!appState.nextQuestionTimer) {
    return;
  }

  window.clearTimeout(appState.nextQuestionTimer);
  appState.nextQuestionTimer = null;
}

function pickRandomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function pickWeightedAnswer(menuItems) {
  const availableCategories = Object.entries(CATEGORY_SHARES)
    .filter(([category]) => menuItems.some((item) => item.category === category))
    .map(([category, weight]) => ({ item: category, weight }));
  const category = pickByWeight(availableCategories);
  let candidates = menuItems.filter((item) => item.category === category);

  if (category === "bento") {
    const newItems = candidates.filter((item) => item.is_new);
    const regularItems = candidates.filter((item) => !item.is_new);

    if (newItems.length && regularItems.length) {
      candidates = Math.random() < NEW_BENTO_SHARE ? newItems : regularItems;
    }
  }

  return pickByWeight(getAnswerPool(candidates).map((item) => ({
    item,
    weight: calculateQuestionWeight(item.id)
  })));
}

function pickByWeight(entries) {
  const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let randomPoint = Math.random() * totalWeight;

  for (const entry of entries) {
    randomPoint -= entry.weight;

    if (randomPoint <= 0) {
      return entry.item;
    }
  }

  return entries[entries.length - 1].item;
}

function getAnswerPool(menuItems) {
  const unaskedItems = menuItems.filter((item) => getScore(item.id).asked === 0);
  const basePool = unaskedItems.length > 0 ? unaskedItems : menuItems;
  const notRecentItems = basePool.filter((item) => !appState.recentAnswerIds.includes(item.id));

  // 未出題を優先しつつ、直近で出た商品はできるだけ避ける。
  return notRecentItems.length >= CHOICE_COUNT ? notRecentItems : basePool;
}

function calculateQuestionWeight(itemId) {
  const score = getScore(itemId);
  const weakPointBonus = (score.incorrect * 1.5) / (score.correct + 1);

  return Math.max(1, 1 + weakPointBonus);
}

function recordQuestionShown(itemId) {
  const score = getScore(itemId);

  appState.scores[itemId] = {
    ...score,
    asked: score.asked + 1
  };
  saveScores(appState.scores);
}

function rememberRecentAnswer(itemId) {
  appState.recentAnswerIds = [
    itemId,
    ...appState.recentAnswerIds.filter((recentId) => recentId !== itemId)
  ].slice(0, RECENT_ANSWER_LIMIT);
}

function recordAnswerResult(itemId, isCorrect) {
  const score = getScore(itemId);
  const nextScore = {
    ...score,
    correct: score.correct + (isCorrect ? 1 : 0),
    incorrect: score.incorrect + (isCorrect ? 0 : 1)
  };

  appState.scores[itemId] = nextScore;
  saveScores(appState.scores);
}

function getScore(itemId) {
  const score = appState.scores[itemId] || {};

  return {
    asked: Number(score.asked) || 0,
    correct: Number(score.correct) || 0,
    incorrect: Number(score.incorrect) || 0
  };
}

function loadScores() {
  try {
    const savedScores = localStorage.getItem(SCORE_STORAGE_KEY);

    return savedScores ? JSON.parse(savedScores) : {};
  } catch (error) {
    console.warn("score load failed", error);
    return {};
  }
}

function saveScores(scores) {
  try {
    localStorage.setItem(SCORE_STORAGE_KEY, JSON.stringify(scores));
  } catch (error) {
    console.warn("score save failed", error);
  }
}

function shuffleArray(items) {
  return [...items].sort(() => Math.random() - 0.5);
}

function useImageFallback(image) {
  image.src = createFallbackImage(image.alt);
}

function createFallbackImage(label) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="176" height="176" viewBox="0 0 176 176">
      <rect width="176" height="176" rx="14" fill="#fff1c9"/>
      <rect x="28" y="42" width="120" height="74" rx="18" fill="#f4b23f"/>
      <rect x="42" y="56" width="92" height="46" rx="12" fill="#fffdf7"/>
      <text x="88" y="140" text-anchor="middle" font-size="18" font-family="sans-serif" fill="#2a1b16">${escapeSvgText(label)}</text>
    </svg>
  `;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function escapeSvgText(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    updateOfflineStatus("\u3053\u306e\u30d6\u30e9\u30a6\u30b6\u3067\u306f\u30aa\u30d5\u30e9\u30a4\u30f3\u4fdd\u5b58\u3092\u4f7f\u3048\u307e\u305b\u3093\u3002");
    return;
  }

  if (!["http:", "https:"].includes(window.location.protocol)) {
    updateOfflineStatus("\u76f4\u63a5\u8d77\u52d5\u4e2d\u3067\u3059\u3002\u3053\u306e\u307e\u307e\u7df4\u7fd2\u3067\u304d\u307e\u3059\u3002");
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("service-worker.js", { updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        updateOfflineStatus("\u30db\u30fc\u30e0\u753b\u9762\u306b\u8ffd\u52a0\u3059\u308b\u3068\u3001\u30aa\u30d5\u30e9\u30a4\u30f3\u3067\u3082\u4f7f\u3048\u307e\u3059\u3002");
      })
      .catch((error) => {
        updateOfflineStatus("\u30aa\u30d5\u30e9\u30a4\u30f3\u4fdd\u5b58\u306e\u6e96\u5099\u306b\u5931\u6557\u3057\u307e\u3057\u305f\u3002\u901a\u4fe1\u74b0\u5883\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044\u3002");
        console.error("service worker registration failed", error);
      });
  });
}

function updateOfflineStatus(message) {
  if (elements.offlineStatus) {
    elements.offlineStatus.textContent = message;
  }
}
