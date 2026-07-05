const APP_VERSION = "20.5";
const MENU_DATA_PATH = `data/menu.json?v=${APP_VERSION}`;
const CACHE_READY_MESSAGE = "音声を聞いて商品を選んでください。";
const CHOICE_COUNT = 3;
const AUTO_NEXT_DELAY_MS = 1200;
const SCORE_STORAGE_KEY = "bentoTrainerScoresV1";
const RECENT_ANSWER_LIMIT = 8;
const CATEGORY_WEIGHTS = {
  "お弁当": 4,
  "おかずのみ": 1.7,
  "サイドメニュー": 1,
  "イベント用": 1.5
};

const appState = {
  menuItems: [],
  scores: {},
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
  choices: document.querySelector("#choices")
};

document.addEventListener("DOMContentLoaded", initializeApp);

async function initializeApp() {
  renderVersionLabel();
  updateOfflineStatus("オフライン準備を確認中...");
  registerServiceWorker();

  try {
    appState.menuItems = await loadMenuItems();
    appState.scores = loadScores();
    startNewQuestion();
  } catch (error) {
    setAudioStatus("データを読み込めませんでした。ファイル構成を確認してください。");
    elements.playButton.disabled = true;
    console.error(error);
  }

  elements.playButton.addEventListener("click", playCurrentAudio);
  elements.nextButton.addEventListener("click", startNewQuestion);
}

function renderVersionLabel() {
  if (!elements.versionLabel) {
    return;
  }

  elements.versionLabel.textContent = `v${APP_VERSION}`;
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

  // 配列を複製して、今後アプリ側で加工しても元データを壊さないようにする。
  return window.BENTO_MENU_ITEMS.map((item) => ({ ...item }));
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
  if (menuItems.length < CHOICE_COUNT) {
    throw new Error(`商品データは${CHOICE_COUNT}件以上必要です。`);
  }

  const answer = pickWeightedAnswer(menuItems);
  const wrongChoices = shuffleArray(menuItems.filter((item) => item.id !== answer.id))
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

  appState.audio.addEventListener("play", () => setAudioStatus("再生中..."));
  appState.audio.addEventListener("ended", () => setAudioStatus(CACHE_READY_MESSAGE));
  appState.audio.addEventListener("error", () => {
    setAudioStatus("音声を再生できません。sounds/ の音声ファイルを確認してください。");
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

  appState.answerLocked = true;
  const isCorrect = selectedItem.id === appState.currentQuestion.answer.id;

  selectedButton.classList.add(isCorrect ? "correct" : "incorrect");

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
  elements.nextButton.hidden = true;
  setAudioStatus("不正解です。音声をもう一度再生します。");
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
  const answerPool = getAnswerPool(menuItems);
  const weightedItems = answerPool.map((item) => ({
    item,
    weight: calculateQuestionWeight(item)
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

function getAnswerPool(menuItems) {
  const unaskedItems = menuItems.filter((item) => getScore(item.id).asked === 0);
  const basePool = unaskedItems.length > 0 ? unaskedItems : menuItems;
  const notRecentItems = basePool.filter((item) => !appState.recentAnswerIds.includes(item.id));

  // 未出題を優先しつつ、直近で出た商品はできるだけ避ける。
  return notRecentItems.length >= CHOICE_COUNT ? notRecentItems : basePool;
}

function calculateQuestionWeight(item) {
  const score = getScore(item.id);
  const categoryWeight = CATEGORY_WEIGHTS[item.category] || 1;
  const weakPointBonus = (score.incorrect * 1.5) / (score.correct + 1);

  return Math.max(0.1, categoryWeight * (1 + weakPointBonus));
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
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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
