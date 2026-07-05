const APP_VERSION = "21";
const MENU_DATA_PATH = `data/menu.json?v=${APP_VERSION}`;
const CACHE_READY_MESSAGE = "音声を聞いて商品を選んでください。";
const CHOICE_COUNT = 3;
const AUTO_NEXT_DELAY_MS = 1200;
const SCORE_STORAGE_KEY = "bentoTrainerScoresV1";
const MVP_ITEM_IDS = ["chicken_nanban", "karaage", "nori"];
const MODE_LABELS = {
  listening: "注文音声",
  kanji: "商品名",
  flash: "フラッシュ"
};

const appState = {
  menuItems: [],
  trainingItems: [],
  scores: {},
  currentMode: "listening",
  currentQuestion: null,
  answerLocked: false,
  audio: null,
  autoPlayEnabled: false,
  flashDuration: 800,
  flashTimer: null,
  nextQuestionTimer: null
};

const elements = {
  modeButtons: document.querySelectorAll(".mode-button"),
  flashButtons: document.querySelectorAll(".flash-button"),
  flashControls: document.querySelector("#flashControls"),
  questionTitle: document.querySelector("#question-title"),
  promptPanel: document.querySelector("#promptPanel"),
  promptLabel: document.querySelector("#promptLabel"),
  promptTitle: document.querySelector("#promptTitle"),
  promptKana: document.querySelector("#promptKana"),
  playButton: document.querySelector("#playButton"),
  nextButton: document.querySelector("#nextButton"),
  audioPanel: document.querySelector(".audio-panel"),
  audioStatus: document.querySelector("#audioStatus"),
  offlineStatus: document.querySelector("#offlineStatus"),
  versionLabel: document.querySelector("#versionLabel"),
  choices: document.querySelector("#choices")
};

document.addEventListener("DOMContentLoaded", initializeApp);

async function initializeApp() {
  renderVersionLabel();
  updateOfflineStatus("オフライン準備を確認中...");
  registerServiceWorker();

  try {
    appState.menuItems = await loadMenuItems();
    appState.trainingItems = getMvpTrainingItems(appState.menuItems);
    appState.scores = loadScores();
    startNewQuestion();
  } catch (error) {
    setAudioStatus("データを読み込めませんでした。ファイル構成を確認してください。");
    elements.playButton.disabled = true;
    console.error(error);
  }

  elements.playButton.addEventListener("click", playCurrentAudio);
  elements.nextButton.addEventListener("click", () => startNewQuestion());
  elements.modeButtons.forEach((button) => {
    button.addEventListener("click", () => changeMode(button.dataset.mode));
  });
  elements.flashButtons.forEach((button) => {
    button.addEventListener("click", () => changeFlashDuration(button));
  });
}

function renderVersionLabel() {
  if (elements.versionLabel) {
    elements.versionLabel.textContent = `v${APP_VERSION}`;
  }
}

async function loadMenuItems() {
  if (window.location.protocol === "file:") {
    return loadEmbeddedMenuItems();
  }

  try {
    const response = await fetch(MENU_DATA_PATH, { cache: "no-cache" });

    if (!response.ok) {
      throw new Error(`menu.json load failed: ${response.status}`);
    }

    return response.json();
  } catch (error) {
    console.warn("menu.json fetch failed. embedded menu data will be used.", error);
    return loadEmbeddedMenuItems();
  }
}

function loadEmbeddedMenuItems() {
  if (!Array.isArray(window.BENTO_MENU_ITEMS)) {
    throw new Error("embedded menu data is not available.");
  }

  return window.BENTO_MENU_ITEMS.map((item) => ({ ...item }));
}

function getMvpTrainingItems(menuItems) {
  const flashReadyItems = menuItems.filter((item) =>
    item.kana && Array.isArray(item.highlight) && item.highlight.length > 0
  );

  if (flashReadyItems.length >= CHOICE_COUNT) {
    return flashReadyItems;
  }

  const mvpItems = MVP_ITEM_IDS
    .map((id) => menuItems.find((item) => item.id === id))
    .filter(Boolean);

  if (mvpItems.length >= CHOICE_COUNT) {
    return mvpItems;
  }

  return menuItems.slice(0, CHOICE_COUNT);
}

function changeMode(mode) {
  if (!MODE_LABELS[mode] || appState.currentMode === mode) {
    return;
  }

  appState.currentMode = mode;
  appState.autoPlayEnabled = false;
  elements.modeButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);
  });
  startNewQuestion();
}

function changeFlashDuration(selectedButton) {
  appState.flashDuration = Number(selectedButton.dataset.flashDuration) || 800;
  elements.flashButtons.forEach((button) => {
    button.classList.toggle("active", button === selectedButton);
  });

  if (appState.currentMode === "flash") {
    startNewQuestion();
  }
}

function startNewQuestion(options = {}) {
  const shouldAutoPlay = Boolean(options.autoPlay);
  clearNextQuestionTimer();
  clearFlashTimer();
  stopCurrentAudio();
  appState.answerLocked = false;
  appState.currentQuestion = createRandomQuestion(appState.trainingItems);
  prepareAudio(appState.currentQuestion.answer);
  renderModeView();
  renderChoices(appState.currentQuestion.choices);
  elements.nextButton.hidden = true;
  elements.playButton.disabled = false;

  if (shouldAutoPlay && appState.currentMode === "listening") {
    playCurrentAudio();
  }
}

function createRandomQuestion(menuItems) {
  if (menuItems.length < CHOICE_COUNT) {
    throw new Error(`商品データは${CHOICE_COUNT}件以上必要です。`);
  }

  const candidates = getAnswerCandidates(menuItems);
  const answer = pickWeightedAnswer(candidates);
  const wrongChoices = shuffleArray(menuItems.filter((item) => item.id !== answer.id))
    .slice(0, CHOICE_COUNT - 1);

  return {
    answer,
    choices: shuffleArray([answer, ...wrongChoices])
  };
}

function getAnswerCandidates(menuItems) {
  if (appState.currentMode !== "listening") {
    return menuItems;
  }

  const itemsWithVoices = menuItems.filter((item) => item.voices && item.voices.length > 0);

  return itemsWithVoices.length > 0 ? itemsWithVoices : menuItems;
}

function renderModeView() {
  elements.promptLabel.textContent = MODE_LABELS[appState.currentMode];
  elements.questionTitle.textContent = appState.currentMode === "listening" ? "注文音声" : "判定";
  elements.audioPanel.hidden = false;
  elements.playButton.hidden = appState.currentMode !== "listening";
  elements.promptPanel.hidden = appState.currentMode === "listening";
  elements.flashControls.hidden = appState.currentMode !== "flash";
  elements.choices.hidden = false;

  if (appState.currentMode === "listening") {
    setAudioStatus(CACHE_READY_MESSAGE);
    return;
  }

  renderPrompt(appState.currentQuestion.answer);

  if (appState.currentMode === "kanji") {
    setAudioStatus("商品名を見て、正しい画像を選んでください。");
    return;
  }

  startFlashPrompt();
}

function renderPrompt(item) {
  elements.promptTitle.innerHTML = renderHighlightedName(item);
  elements.promptTitle.classList.remove("hidden-text");
  elements.promptKana.textContent = item.kana || item.reading || "";
  elements.promptKana.hidden = appState.currentMode === "flash";
}

function startFlashPrompt() {
  elements.choices.hidden = true;
  elements.promptKana.hidden = true;
  setAudioStatus("商品名を覚えてください。");
  appState.flashTimer = window.setTimeout(() => {
    elements.promptTitle.classList.add("hidden-text");
    elements.choices.hidden = false;
    setAudioStatus("覚えた商品を選んでください。");
  }, appState.flashDuration);
}

function renderHighlightedName(item) {
  const highlights = item.highlight || [];

  if (highlights.length === 0) {
    return escapeHtml(item.name);
  }

  let html = escapeHtml(item.name);
  highlights.forEach((word) => {
    html = html.replaceAll(
      escapeHtml(word),
      `<span class="kanji-highlight">${escapeHtml(word)}</span>`
    );
  });

  return html;
}

function prepareAudio(answerItem) {
  const voices = answerItem.voices || [];

  if (voices.length === 0) {
    appState.audio = null;
    return;
  }

  const voicePath = pickRandomItem(voices);
  const audioSource = `${voicePath}?v=${APP_VERSION}`;
  appState.audio = new Audio(audioSource);
  appState.audio.preload = "auto";

  appState.audio.addEventListener("play", () => setAudioStatus("再生中..."));
  appState.audio.addEventListener("ended", () => {
    setAudioStatus(appState.currentMode === "listening" ? CACHE_READY_MESSAGE : "画像を選んでください。");
  });
  appState.audio.addEventListener("error", () => {
    setAudioStatus("音声を再生できません。sounds/ の音声ファイルを確認してください。");
  });
}

async function playCurrentAudio() {
  if (!appState.audio) {
    setAudioStatus("この問題には音声がありません。画像を選んでください。");
    return;
  }

  try {
    appState.autoPlayEnabled = true;
    appState.audio.currentTime = 0;
    await appState.audio.play();
  } catch (error) {
    setAudioStatus("iPhoneではボタンをもう一度押すと再生できる場合があります。");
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

  const isCorrect = selectedItem.id === appState.currentQuestion.answer.id;
  selectedButton.classList.add(isCorrect ? "correct" : "incorrect");

  if (isCorrect) {
    appState.answerLocked = true;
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
  showIncorrectResult();

  if (appState.currentMode === "listening") {
    playCurrentAudio();
  }
}

function disableChoices() {
  const choiceButtons = elements.choices.querySelectorAll(".choice-card");
  choiceButtons.forEach((button) => {
    button.disabled = true;
  });
}

function showCorrectResult() {
  elements.nextButton.hidden = true;
  setAudioStatus("正解です。次の問題へ進みます。");
}

function showIncorrectResult() {
  const answerName = appState.currentQuestion.answer.name;

  if (appState.currentMode === "listening") {
    setAudioStatus("不正解です。音声をもう一度再生します。");
    return;
  }

  setAudioStatus(`不正解です。正解は ${answerName}`);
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

function clearFlashTimer() {
  if (!appState.flashTimer) {
    return;
  }

  window.clearTimeout(appState.flashTimer);
  appState.flashTimer = null;
}

function pickRandomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function pickWeightedAnswer(menuItems) {
  const weightedItems = menuItems.map((item) => ({
    item,
    weight: calculateQuestionWeight(item.id)
  }));
  const totalWeight = weightedItems.reduce((sum, entry) => sum + entry.weight, 0);
  let randomPoint = Math.random() * totalWeight;

  for (const entry of weightedItems) {
    randomPoint -= entry.weight;

    if (randomPoint <= 0) {
      return entry.item;
    }
  }

  return pickRandomItem(menuItems);
}

function calculateQuestionWeight(itemId) {
  const score = getScore(itemId);
  const weakPointBonus = (score.incorrect * 3) / (score.correct + 1);

  return Math.max(1, 1 + weakPointBonus);
}

function recordAnswerResult(itemId, isCorrect) {
  const score = getScore(itemId);
  const nextScore = {
    correct: score.correct + (isCorrect ? 1 : 0),
    incorrect: score.incorrect + (isCorrect ? 0 : 1)
  };

  appState.scores[itemId] = nextScore;
  saveScores(appState.scores);
}

function getScore(itemId) {
  const score = appState.scores[itemId] || {};

  return {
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

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeSvgText(text) {
  return escapeHtml(text);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    updateOfflineStatus("このブラウザではオフライン保存を使えません。");
    return;
  }

  if (!["http:", "https:"].includes(window.location.protocol)) {
    updateOfflineStatus("直接起動中です。Macではこのまま使えます。");
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("service-worker.js")
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        updateOfflineStatus("ホーム画面に追加するとPCなしで使えます。");
      })
      .catch((error) => {
        updateOfflineStatus("オフライン保存の準備に失敗しました。通信環境を確認してください。");
        console.error("service worker registration failed", error);
      });
  });
}

function updateOfflineStatus(message) {
  if (!elements.offlineStatus) {
    return;
  }

  elements.offlineStatus.textContent = message;
}
