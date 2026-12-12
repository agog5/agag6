const FIREBASE_DB_URL = "https://steal-dino-run-default-rtdb.firebaseio.com";

const CANVAS_W = 800;
const CANVAS_H = 250;
const GROUND_Y = 200;
const PLAYER_START_Y = 155;
const BASE_SPEED = 6;
const SCORE_RATE = 0.15;
const GRAVITY = 0.6;
const JUMP_VELOCITY = -11.5;
const PLAYER_WIDTH = 40;
const PLAYER_HEIGHT = 45;

const LEADERBOARD_LIMIT = 10;
const MP_MAX_PLAYERS = 2;
const RESTART_GRACE_MS = 2000;

let db = null;
try {
    firebase.initializeApp({
        apiKey: "AIzaSyAmTW5mRhW3qtm5IkCnQylpClhgBUJpsVk",
        projectId: "steal-dino-run",
        databaseURL: FIREBASE_DB_URL
    });
    db = firebase.database();
} catch (err) {
    console.error("Firebase не инициализирован:", err);
}

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const nicknameScreen = document.getElementById("nickname-screen");
const nicknameInput = document.getElementById("nickname-input");
const btnSaveNick = document.getElementById("btn-save-nick");
const displayNickname = document.getElementById("display-nickname");
const btnChangeNick = document.getElementById("btn-change-nick");

const mainMenu = document.getElementById("main-menu");
const gameScreen = document.getElementById("game-screen");
const btnStart = document.getElementById("btn-start");
const btnChar = document.getElementById("btn-char");
const btnMaps = document.getElementById("btn-maps");
const btnBackMenu = document.getElementById("btn-back-menu");

const skinsModal = document.getElementById("skins-modal");
const btnCloseSkins = document.getElementById("btn-close-skins");
const skinItems = document.querySelectorAll(".skin-item");

const mapsModal = document.getElementById("maps-modal");
const btnCloseMaps = document.getElementById("btn-close-maps");
const mapItems = document.querySelectorAll(".map-item");

const leaderboardModal = document.getElementById("leaderboard-modal");
const btnLeaderboard = document.getElementById("btn-leaderboard");
const btnCloseLeader = document.getElementById("btn-close-leader");
const leaderboardBody = document.getElementById("leaderboard-body");

const creditsModal = document.getElementById("credits-modal");
const btnCredits = document.getElementById("btn-credits");
const btnCloseCredits = document.getElementById("btn-close-credits");

const btnMultiplayer = document.getElementById("btn-multiplayer");
const mpModal = document.getElementById("mp-modal");
const btnCreateRoom = document.getElementById("btn-create-room");
const btnJoinRoom = document.getElementById("btn-join-room");
const btnCloseMp = document.getElementById("btn-close-mp");
const roomCodeInput = document.getElementById("room-code-input");
const mpStatus = document.getElementById("mp-status");

let score = 0;
let gameSpeed = BASE_SPEED;
let isGameStarted = false;
let isGameOver = false;
let currentCharacter = "dino";
let currentMap = "devils";
let playerNickname = localStorage.getItem("dino_player_nick") || "";
let playerId = localStorage.getItem("dino_player_id");
if (!playerId) {
    playerId = "p_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
    localStorage.setItem("dino_player_id", playerId);
}

let highScore = Number(localStorage.getItem(highScoreKey())) || 0;
let leaderboard = [];

let seedValue = Math.random() * 10000;
let isMultiplayer = false;
let isRoomCreator = false;
let currentRoomId = null;
let roomRef = null;
let opponentData = null;
let opponentDead = false;
let iAmDead = false;
let mpVotes = 0;
let restartCooldownUntil = 0;
let mpSyncTimer = 0;
let mpObstacleSeq = 0;
let lastSharedPush = 0;

let skyDunes = [];
let farDunes = [];
let nearDunes = [];
let particles = [];
let windLines = [];
let obstacles = [];
let sharedObstacles = [];

let spawnTimer = 0;
let nextSpawnInterval = 90;
let spinAngle = 0;
let animationId = null;

let lastFrameTime = 0;

function highScoreKey() {
    return `dino_high_${playerNickname || "guest"}`;
}

function seededRandom() {
    seedValue = (seedValue * 9301 + 49297) % 233280;
    return seedValue / 233280;
}

function safeNum(v, fallback) {
    return typeof v === "number" && isFinite(v) ? v : fallback;
}

function sameNick(a, b) {
    return String(a || "").trim() === String(b || "").trim();
}

if (playerNickname) {
    nicknameInput.value = playerNickname;
    displayNickname.textContent = playerNickname;
}

function confirmNickname() {
    const cleanNick = nicknameInput.value.trim();
    if (!cleanNick) {
        nicknameInput.classList.add("input-error");
        nicknameInput.focus();
        return;
    }
    nicknameInput.classList.remove("input-error");
    playerNickname = cleanNick;
    localStorage.setItem("dino_player_nick", playerNickname);
    displayNickname.textContent = playerNickname;
    highScore = Number(localStorage.getItem(highScoreKey())) || 0;

    nicknameScreen.classList.add("hidden");
    mainMenu.classList.remove("hidden");
}

btnSaveNick.addEventListener("click", confirmNickname);
nicknameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") confirmNickname();
});

btnChangeNick.addEventListener("click", () => {
    mainMenu.classList.add("hidden");
    nicknameScreen.classList.remove("hidden");
    nicknameInput.focus();
});

async function saveScoreToLeaderboard(name, finalScore) {
    if (!db) return;
    const cleanScore = Math.floor(finalScore);
    if (cleanScore <= 0 || !name) return;

    const safeKey = name.trim().toLowerCase().replace(/[.#$\[\]\/]/g, "_");
    const playerUrl = `${FIREBASE_DB_URL}/leaderboard/${safeKey}.json`;

    try {
        const res = await fetch(playerUrl);
        const existingData = await res.json();

        if (!existingData || cleanScore > existingData.score) {
            await fetch(playerUrl, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: name.trim(),
                    score: cleanScore,
                    updatedAt: Date.now()
                })
            });
        }
    } catch (err) {
        console.error("Ошибка сохранения в Firebase:", err);
    }
}

async function renderLeaderboard() {
    leaderboardBody.innerHTML = `<tr><td colspan="3" class="leaderboard-empty">Загрузка рекордов из облака...</td></tr>`;

    if (!db) {
        leaderboardBody.innerHTML = `<tr><td colspan="3" class="leaderboard-empty">Firebase не подключён</td></tr>`;
        return;
    }

    try {
        const res = await fetch(`${FIREBASE_DB_URL}/leaderboard.json`);
        const data = await res.json();

        if (!data) {
            leaderboardBody.innerHTML = `<tr><td colspan="3" class="leaderboard-empty">Пока нет рекордов. Сыграйте первый заезд!</td></tr>`;
            return;
        }

        leaderboard = Object.values(data)
            .sort((a, b) => b.score - a.score)
            .slice(0, LEADERBOARD_LIMIT);

        leaderboardBody.innerHTML = "";
        leaderboard.forEach((entry, index) => {
            const tr = document.createElement("tr");
            if (index === 0) tr.classList.add("rank-1");
            else if (index === 1) tr.classList.add("rank-2");
            else if (index === 2) tr.classList.add("rank-3");

            const medal = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : `${index + 1}`;
            tr.innerHTML = `
                <td>${medal}</td>
                <td>${entry.name}</td>
                <td>${String(entry.score).padStart(5, "0")}</td>
            `;
            leaderboardBody.appendChild(tr);
        });
    } catch (err) {
        leaderboardBody.innerHTML = `<tr><td colspan="3" class="leaderboard-empty">Не удалось загрузить таблицу. Проверьте интернет.</td></tr>`;
        console.error("Ошибка загрузки из Firebase:", err);
    }
}

btnLeaderboard.addEventListener("click", () => {
    renderLeaderboard();
    leaderboardModal.classList.remove("hidden");
});

btnCloseLeader.addEventListener("click", () => leaderboardModal.classList.add("hidden"));
leaderboardModal.addEventListener("click", (e) => {
    if (e.target === leaderboardModal) leaderboardModal.classList.add("hidden");
});

btnChar.addEventListener("click", () => skinsModal.classList.remove("hidden"));
btnCloseSkins.addEventListener("click", () => skinsModal.classList.add("hidden"));
skinsModal.addEventListener("click", (e) => {
    if (e.target === skinsModal) skinsModal.classList.add("hidden");
});

skinItems.forEach(item => {
    item.addEventListener("click", () => {
        skinItems.forEach(i => i.classList.remove("active"));
        item.classList.add("active");
        currentCharacter = item.getAttribute("data-skin");
    });
});

btnMaps.addEventListener("click", () => mapsModal.classList.remove("hidden"));
btnCloseMaps.addEventListener("click", () => mapsModal.classList.add("hidden"));
mapsModal.addEventListener("click", (e) => {
    if (e.target === mapsModal) mapsModal.classList.add("hidden");
});

mapItems.forEach(item => {
    item.addEventListener("click", () => {
        mapItems.forEach(i => i.classList.remove("active"));
        item.classList.add("active");
        currentMap = item.getAttribute("data-map");
    });
});

btnCredits.addEventListener("click", () => creditsModal.classList.remove("hidden"));
btnCloseCredits.addEventListener("click", () => creditsModal.classList.add("hidden"));
creditsModal.addEventListener("click", (e) => {
    if (e.target === creditsModal) creditsModal.classList.add("hidden");
});

if (btnMultiplayer && mpModal) {
    btnMultiplayer.addEventListener("click", () => {
        mpStatus.textContent = "Создайте комнату или введите код друга";
        mpModal.classList.remove("hidden");
    });

    btnCloseMp.addEventListener("click", () => {
        leaveMultiplayerRoom();
        mpModal.classList.add("hidden");
    });

    btnCreateRoom.addEventListener("click", async () => {
        if (!db) { mpStatus.textContent = "Firebase недоступен"; return; }
        const code = String(Math.floor(1000 + Math.random() * 9000));
        const startSeed = Math.floor(Math.random() * 99999);
        currentRoomId = code;
        isRoomCreator = true;
        mpVotes = 0;
        mpObstacleSeq = 0;
        lastSharedPush = 0;
        restartCooldownUntil = 0;
        iAmDead = false;
        opponentDead = false;
        mpStatus.textContent = `КОД КОМНАТЫ: ${code} — Ждём соперника...`;

        await db.ref(`rooms/${code}`).set({
            seed: startSeed,
            status: "waiting",
            creator: playerNickname,
            players: {
                [playerNickname]: { y: PLAYER_START_Y, skin: currentCharacter, alive: true, score: 0 }
            },
            votes: {},
            obstacles: {}
        });

        listenRoom(code);
    });

    btnJoinRoom.addEventListener("click", async () => {
        if (!db) { mpStatus.textContent = "Firebase недоступен"; return; }
        const code = roomCodeInput.value.trim();
        if (code.length !== 4) {
            mpStatus.textContent = "Введите 4-значный код!";
            return;
        }

        const snap = await db.ref(`rooms/${code}`).once("value");
        const room = snap.val();
        if (!room) {
            mpStatus.textContent = "Комната не найдена!";
            return;
        }
        if (sameNick(room.creator, playerNickname)) {
            mpStatus.textContent = "Это ваша комната — ждите соперника!";
            return;
        }
        if (Object.keys(room.players || {}).length >= MP_MAX_PLAYERS) {
            mpStatus.textContent = "Комната заполнена!";
            return;
        }
        if (room.status === "closed" || room.status === "finished") {
            mpStatus.textContent = "Комната закрыта!";
            return;
        }

        currentRoomId = code;
        isRoomCreator = false;
        mpVotes = 0;
        mpObstacleSeq = 0;
        lastSharedPush = 0;
        restartCooldownUntil = 0;
        iAmDead = false;
        opponentDead = false;
        await db.ref(`rooms/${code}/players/${playerNickname}`).set({
            y: PLAYER_START_Y, skin: currentCharacter, alive: true, score: 0
        });
        await db.ref(`rooms/${code}/status`).set("playing");

        listenRoom(code);
    });
}

function leaveMultiplayerRoom() {
    if (roomRef) roomRef.off();
    if (currentRoomId && db) {
        db.ref(`rooms/${currentRoomId}/players/${playerNickname}`).remove();
        db.ref(`rooms/${currentRoomId}/votes/${playerNickname}`).remove();
        if (isRoomCreator) {
            db.ref(`rooms/${currentRoomId}/status`).set("closed");
        }
    }
    isMultiplayer = false;
    isRoomCreator = false;
    currentRoomId = null;
    opponentData = null;
    opponentDead = false;
    iAmDead = false;
    mpVotes = 0;
    restartCooldownUntil = 0;
    sharedObstacles = [];
    mpObstacleSeq = 0;
    lastSharedPush = 0;
}

function applySharedObstacles(roomObstacles) {
    if (!roomObstacles) {
        sharedObstacles = [];
        return;
    }

    const existingById = new Map(sharedObstacles.map(o => [o._id, o]));
    const next = [];

    for (const id in roomObstacles) {
        const o = roomObstacles[id];
        if (!o) continue;
        if (typeof o.x !== "number" || typeof o.w !== "number" || typeof o.h !== "number") continue;

        let ob = existingById.get(id);
        if (!ob) {
            ob = new Obstacle(o.x, o.w, o.h);
            ob._id = id;
            ob._targetX = o.x;
        } else {
            ob._targetX = o.x;
            if (typeof o.w === "number") ob.width = o.w;
            if (typeof o.h === "number") {
                ob.height = o.h;
                ob.y = GROUND_Y - ob.height;
            }
        }
        next.push(ob);
    }
    sharedObstacles = next;
}

function listenRoom(code) {
    if (!db) return;
    roomRef = db.ref(`rooms/${code}`);
    roomRef.on("value", (snap) => {
        try {
            const room = snap.val();
            if (!room) return;

            const players = room.players || {};
            let anyDead = false;
            let myDead = false;
            let oppDead = false;
            let foundMe = false;

            opponentData = null;

            for (const name in players) {
                const p = players[name] || {};
                if (p.alive === false) anyDead = true;

                if (sameNick(name, playerNickname)) {
                    foundMe = true;
                    if (p.alive === false) myDead = true;
                } else {
                    opponentData = {
                        name: name,
                        y: safeNum(p.y, PLAYER_START_Y),
                        skin: p.skin || "dino",
                        alive: p.alive !== false,
                        score: safeNum(p.score, 0)
                    };
                    if (p.alive === false) oppDead = true;
                }
            }

            if (!foundMe) myDead = false;
            iAmDead = myDead;
            opponentDead = oppDead;

            if (room.status === "playing" && !isGameStarted) {
                seedValue = safeNum(room.seed, Math.random() * 10000);
                isMultiplayer = true;
                mpModal.classList.add("hidden");
                mainMenu.classList.add("hidden");
                gameScreen.classList.remove("hidden");
                isGameStarted = true;
                resetGame(true);
                applySharedObstacles(room.obstacles);
                return;
            }

            if (isMultiplayer && isGameStarted) {
                applySharedObstacles(room.obstacles);
            }

            if (isMultiplayer && isGameStarted && !isGameOver && anyDead) {
                if (Date.now() < restartCooldownUntil) {
                    // карантин после рестарта — игнорируем смерть
                } else {
                    isGameOver = true;
                    if (myDead) {
                        saveScoreToLeaderboard(playerNickname, score);
                        if (score > highScore) {
                            highScore = Math.floor(score);
                            localStorage.setItem(highScoreKey(), highScore);
                        }
                    }
                }
            }

            const votes = room.votes || {};
            mpVotes = Object.keys(votes).length;

            if (isMultiplayer && isGameStarted && mpVotes >= MP_MAX_PLAYERS) {
                restartCooldownUntil = Date.now() + RESTART_GRACE_MS;
                mpVotes = 0;
                isGameOver = false;
                iAmDead = false;
                opponentDead = false;

                const updates = {};
                for (const name in players) {
                    updates[`rooms/${code}/players/${name}/alive`] = true;
                    updates[`rooms/${code}/players/${name}/score`] = 0;
                    updates[`rooms/${code}/players/${name}/y`] = PLAYER_START_Y;
                }
                updates[`rooms/${code}/votes`] = null;
                updates[`rooms/${code}/obstacles`] = null;
                try {
                    db.ref().update(updates).catch(err => console.error("Ошибка рестарта:", err));
                } catch (err) {
                    console.error("Ошибка рестарта (sync):", err);
                }

                resetGame(true);
            }
        } catch (err) {
            console.error("Ошибка в listenRoom:", err);
        }
    });
}

function voteRestart() {
    if (!isMultiplayer || !currentRoomId || !db) return;
    db.ref(`rooms/${currentRoomId}/votes/${playerNickname}`).set(true);
}

btnStart.addEventListener("click", () => {
    mainMenu.classList.add("hidden");
    gameScreen.classList.remove("hidden");
    isGameStarted = true;
    isMultiplayer = false;
    resetGame();
});

btnBackMenu.addEventListener("click", returnToMenu);

function returnToMenu() {
    leaveMultiplayerRoom();
    isGameStarted = false;
    isGameOver = false;
    if (animationId) cancelAnimationFrame(animationId);
    gameScreen.classList.add("hidden");
    mainMenu.classList.remove("hidden");
}

function handleActionInput() {
    if (!isGameStarted) return;
    if (isGameOver) {
        if (isMultiplayer) voteRestart();
        else resetGame();
    } else {
        player.jump();
    }
}

document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    if ((e.key === " " || e.key === "ArrowUp") && isGameStarted) {
        handleActionInput();
        e.preventDefault();
    } else if (e.key === "Escape" && isGameStarted) {
        returnToMenu();
    }
});

canvas.addEventListener("mousedown", handleActionInput);
canvas.addEventListener("touchstart", (e) => {
    handleActionInput();
    e.preventDefault();
}, { passive: false });

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        lastFrameTime = 0;
    }
});

class Dune {
    constructor(layer, startX = null) {
        this.layer = layer;
        this.x = startX !== null ? startX : CANVAS_W + Math.random() * 150;

        if (currentMap === "devils") {
            this.width = Math.random() * 80 + 60;
            if (layer === "sky") { this.height = Math.random() * 60 + 60; this.speed = 0.2; this.color = "#84532c"; }
            else if (layer === "far") { this.height = Math.random() * 50 + 40; this.speed = 0.5; this.color = "#a16b3d"; }
            else { this.height = Math.random() * 30 + 20; this.speed = 1.2; this.color = "#be834e"; }
        } else if (currentMap === "sandiego") {
            this.width = Math.random() * 240 + 180;
            if (layer === "sky") { this.height = Math.random() * 20 + 15; this.speed = 0.3; this.color = "#2980b9"; }
            else if (layer === "far") { this.height = Math.random() * 25 + 10; this.speed = 0.6; this.color = "#eccc68"; }
            else { this.height = Math.random() * 15 + 8; this.speed = 1.3; this.color = "#ffdd59"; }
        } else {
            this.width = Math.random() * 120 + 90;
            if (layer === "sky") { this.height = Math.random() * 90 + 70; this.speed = 0.15; this.color = "#57606f"; }
            else if (layer === "far") { this.height = Math.random() * 65 + 45; this.speed = 0.45; this.color = "#747d8c"; }
            else { this.height = Math.random() * 35 + 20; this.speed = 1.1; this.color = "#a4b0be"; }
        }
    }

    update() {
        this.x -= this.speed * (gameSpeed / BASE_SPEED);
    }

    draw() {
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.moveTo(this.x, GROUND_Y);
        if (currentMap === "rocky") {
            ctx.lineTo(this.x + this.width * 0.5, GROUND_Y - this.height);
            ctx.lineTo(this.x + this.width, GROUND_Y);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.moveTo(this.x + this.width * 0.5, GROUND_Y - this.height);
            ctx.lineTo(this.x + this.width * 0.35, GROUND_Y - this.height * 0.7);
            ctx.lineTo(this.x + this.width * 0.65, GROUND_Y - this.height * 0.7);
            ctx.fill();
        } else {
            ctx.quadraticCurveTo(this.x + this.width / 2, GROUND_Y - this.height * 1.6, this.x + this.width, GROUND_Y);
            ctx.fill();
        }
    }
}

class Obstacle {
    constructor(x = null, w = null, h = null) {
        this.x = x !== null ? x : CANVAS_W + 20;
        if (w !== null && h !== null) {
            this.width = w;
            this.height = h;
        } else {
            const variant = isMultiplayer ? seededRandom() : Math.random();
            if (variant < 0.4) { this.width = 22; this.height = 38; }
            else if (variant < 0.8) { this.width = 34; this.height = 46; }
            else { this.width = 48; this.height = 30; }
        }
        this.y = GROUND_Y - this.height;
    }

    update() {
        this.x -= gameSpeed;
    }

    draw() {
        if (currentMap === "devils") {
            ctx.fillStyle = "#27ae60";
            ctx.fillRect(this.x + 6, this.y, this.width - 12, this.height);
            ctx.fillRect(this.x, this.y + 10, 6, 14);
            ctx.fillRect(this.x + this.width - 6, this.y + 6, 6, 14);
            ctx.fillStyle = "#1e8449";
            ctx.fillRect(this.x + this.width / 2 - 1, this.y + 4, 2, this.height - 6);
        } else if (currentMap === "sandiego") {
            ctx.fillStyle = "#ee5253";
            ctx.beginPath();
            ctx.arc(this.x + this.width / 2, this.y + this.height / 2 + 4, this.width / 2, Math.PI, 0);
            ctx.fill();
            ctx.fillRect(this.x + 2, this.y + this.height / 2 + 4, this.width - 4, this.height / 2 - 4);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(this.x + 8, this.y + 10, 4, 4);
            ctx.fillRect(this.x + this.width - 12, this.y + 10, 4, 4);
        } else {
            ctx.fillStyle = "#48dbfb";
            ctx.beginPath();
            ctx.moveTo(this.x, GROUND_Y);
            ctx.lineTo(this.x + this.width * 0.3, this.y);
            ctx.lineTo(this.x + this.width * 0.6, this.y + 12);
            ctx.lineTo(this.x + this.width * 0.8, this.y + 4);
            ctx.lineTo(this.x + this.width, GROUND_Y);
            ctx.fill();
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            ctx.stroke();
        }
    }
}

function spawnJumpParticles() {
    for (let i = 0; i < 8; i++) {
        particles.push({
            x: player.x + player.width / 2,
            y: GROUND_Y - 2,
            vx: (Math.random() - 0.5) * 4,
            vy: -Math.random() * 3,
            life: 20
        });
    }
}

const SKIN_DRAWERS = {
    dino: function drawJohnnyDino() {
        const gallop = this.isJumping ? -3 : Math.sin(spinAngle * 2.5) * 4;

        ctx.fillStyle = "#b2bec3";
        ctx.beginPath();
        ctx.moveTo(this.x + 2, this.y + 24);
        ctx.quadraticCurveTo(this.x - 10, this.y + 26 + gallop * 0.5, this.x - 6, this.y + 36);
        ctx.lineTo(this.x + 4, this.y + 28);
        ctx.fill();

        ctx.strokeStyle = "#dfe6e9";
        ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(this.x + 7, this.y + 33);
        ctx.lineTo(this.x + 3 - gallop, this.y + 44);
        ctx.moveTo(this.x + 27, this.y + 33);
        ctx.lineTo(this.x + 33 + gallop, this.y + 43);
        ctx.stroke();

        ctx.fillStyle = "#2d3436";
        ctx.fillRect(this.x + 1 - gallop, this.y + 42, 4, 3);
        ctx.fillRect(this.x + 31 + gallop, this.y + 41, 4, 3);

        ctx.fillStyle = "#f5f6fa";
        ctx.beginPath();
        ctx.ellipse(this.x + 17, this.y + 29, 15, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#7f8fa6";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "#f5f6fa";
        ctx.beginPath();
        ctx.moveTo(this.x + 26, this.y + 27);
        ctx.lineTo(this.x + 33, this.y + 13);
        ctx.lineTo(this.x + 42, this.y + 20);
        ctx.lineTo(this.x + 38, this.y + 24);
        ctx.lineTo(this.x + 31, this.y + 31);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#95a5a6";
        ctx.beginPath();
        ctx.moveTo(this.x + 32, this.y + 13);
        ctx.lineTo(this.x + 24, this.y + 22);
        ctx.lineTo(this.x + 28, this.y + 24);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#2f3640";
        ctx.fillRect(this.x + 35, this.y + 16, 2, 2);

        ctx.fillStyle = "#3498db";
        ctx.fillRect(this.x + 15, this.y + 11, 8, 11);

        ctx.fillStyle = "#f1c40f";
        ctx.beginPath();
        ctx.arc(this.x + 20, this.y + 8, 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(this.x + 20, this.y + 5.5, 4.5, Math.PI, 0);
        ctx.fill();
        ctx.strokeStyle = "#2980b9";
        ctx.lineWidth = 1.2;
        ctx.stroke();
    },

    gyro: function drawGyro() {
        const gallop = this.isJumping ? -3 : Math.sin(spinAngle * 2.5) * 4;
        const capeWave = Math.sin(spinAngle * 2) * 3;

        ctx.fillStyle = "#c8a165";
        ctx.beginPath();
        ctx.moveTo(this.x + 2, this.y + 24);
        ctx.quadraticCurveTo(this.x - 11, this.y + 25 + gallop * 0.5, this.x - 7, this.y + 35);
        ctx.lineTo(this.x + 4, this.y + 28);
        ctx.fill();

        ctx.strokeStyle = "#8e441d";
        ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(this.x + 7, this.y + 33);
        ctx.lineTo(this.x + 3 - gallop, this.y + 44);
        ctx.moveTo(this.x + 27, this.y + 33);
        ctx.lineTo(this.x + 33 + gallop, this.y + 43);
        ctx.stroke();

        ctx.fillStyle = "#1abc9c";
        ctx.fillRect(this.x + 2 - gallop, this.y + 38, 4, 3.5);
        ctx.fillRect(this.x + 30 + gallop, this.y + 37, 4, 3.5);

        ctx.fillStyle = "#1e272e";
        ctx.fillRect(this.x + 1 - gallop, this.y + 42, 4, 3);
        ctx.fillRect(this.x + 31 + gallop, this.y + 41, 4, 3);

        const horseGrad = ctx.createLinearGradient(this.x + 5, this.y + 22, this.x + 30, this.y + 36);
        horseGrad.addColorStop(0, "#e67e22");
        horseGrad.addColorStop(0.5, "#b84b14");
        horseGrad.addColorStop(1, "#6e2c00");
        ctx.fillStyle = horseGrad;
        ctx.beginPath();
        ctx.ellipse(this.x + 17, this.y + 29, 15, 7, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#b2bec3";
        ctx.beginPath();
        ctx.moveTo(this.x + 6, this.y + 23);
        ctx.lineTo(this.x + 15, this.y + 23);
        ctx.lineTo(this.x + 13, this.y + 30);
        ctx.lineTo(this.x + 4, this.y + 29);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#b84b14";
        ctx.beginPath();
        ctx.moveTo(this.x + 26, this.y + 27);
        ctx.lineTo(this.x + 33, this.y + 13);
        ctx.lineTo(this.x + 42, this.y + 20);
        ctx.lineTo(this.x + 38, this.y + 24);
        ctx.lineTo(this.x + 31, this.y + 31);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#c0392b";
        ctx.beginPath();
        ctx.moveTo(this.x + 32, this.y + 13);
        ctx.lineTo(this.x + 39, this.y + 17);
        ctx.lineTo(this.x + 36, this.y + 22);
        ctx.lineTo(this.x + 30, this.y + 19);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#eab543";
        ctx.beginPath();
        ctx.arc(this.x + 40, this.y + 21, 2.3, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#1abc9c";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(this.x + 21, this.y + 23);
        ctx.lineTo(this.x + 25, this.y + 35);
        ctx.moveTo(this.x + 23, this.y + 29);
        ctx.lineTo(this.x + 33, this.y + 27);
        ctx.stroke();

        ctx.fillStyle = "#2980b9";
        ctx.beginPath();
        ctx.moveTo(this.x + 17, this.y + 13);
        ctx.quadraticCurveTo(this.x + 4, this.y + 12 + capeWave, this.x - 7, this.y + 15 - capeWave);
        ctx.lineTo(this.x - 4, this.y + 21 - capeWave);
        ctx.quadraticCurveTo(this.x + 7, this.y + 18, this.x + 17, this.y + 17);
        ctx.fill();

        ctx.fillStyle = "#d4ac0d";
        ctx.beginPath();
        ctx.moveTo(this.x + 17, this.y + 21);
        ctx.lineTo(this.x + 21, this.y + 30);
        ctx.lineTo(this.x + 17, this.y + 31);
        ctx.lineTo(this.x + 14, this.y + 23);
        ctx.fill();

        ctx.fillStyle = "#5b2c6f";
        ctx.fillRect(this.x + 16, this.y + 11, 8, 10);

        ctx.fillStyle = "#2ecc71";
        ctx.beginPath();
        ctx.arc(this.x + 27, this.y + 15, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#196f3d";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "#f5d76e";
        ctx.beginPath();
        ctx.moveTo(this.x + 19, this.y + 7);
        ctx.lineTo(this.x + 13, this.y + 11);
        ctx.lineTo(this.x + 18, this.y + 12);
        ctx.fill();

        ctx.fillStyle = "#fad390";
        ctx.beginPath();
        ctx.arc(this.x + 21, this.y + 8, 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#4e342e";
        ctx.beginPath();
        ctx.ellipse(this.x + 21, this.y + 5.5, 9, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(this.x + 17, this.y + 2, 8, 3.5);

        ctx.fillStyle = "#f1c40f";
        ctx.fillRect(this.x + 18, this.y + 4.5, 1.5, 1.5);
        ctx.fillRect(this.x + 21, this.y + 4.5, 1.5, 1.5);
        ctx.fillRect(this.x + 24, this.y + 4.5, 1.5, 1.5);
    },

    diego: function drawDiego() {
        const runCycle = this.isJumping ? 4 : Math.sin(spinAngle * 2.8) * 6;
        const jawOpen = this.isJumping ? 4 : Math.abs(Math.sin(spinAngle * 1.5)) * 2.5;

        ctx.fillStyle = "#0abde3";
        ctx.beginPath();
        ctx.moveTo(this.x + 12, this.y + 23);
        ctx.quadraticCurveTo(this.x - 6, this.y + 20 + runCycle * 0.3, this.x - 14, this.y + 25);
        ctx.quadraticCurveTo(this.x - 4, this.y + 28, this.x + 12, this.y + 31);
        ctx.fill();

        ctx.strokeStyle = "#f1c40f";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(this.x - 10, this.y + 25);
        ctx.lineTo(this.x + 8, this.y + 28);
        ctx.stroke();

        ctx.strokeStyle = "#192a56";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(this.x + 15, this.y + 30);
        ctx.lineTo(this.x + 11 - runCycle, this.y + 38);
        ctx.lineTo(this.x + 15 - runCycle, this.y + 44);
        ctx.stroke();

        const bodyGrad = ctx.createLinearGradient(this.x + 10, this.y + 10, this.x + 30, this.y + 35);
        bodyGrad.addColorStop(0, "#48dbfb");
        bodyGrad.addColorStop(0.6, "#0abde3");
        bodyGrad.addColorStop(1, "#273c75");
        ctx.fillStyle = bodyGrad;

        ctx.beginPath();
        ctx.moveTo(this.x + 10, this.y + 24);
        ctx.lineTo(this.x + 21, this.y + 11);
        ctx.lineTo(this.x + 29, this.y + 15);
        ctx.lineTo(this.x + 26, this.y + 32);
        ctx.lineTo(this.x + 12, this.y + 33);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#a3e4d7";
        ctx.beginPath();
        ctx.moveTo(this.x + 25, this.y + 16);
        ctx.lineTo(this.x + 29, this.y + 24);
        ctx.lineTo(this.x + 23, this.y + 32);
        ctx.lineTo(this.x + 22, this.y + 18);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "#f1c40f";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(this.x + 23, this.y + 20);
        ctx.lineTo(this.x + 28, this.y + 22);
        ctx.moveTo(this.x + 23, this.y + 25);
        ctx.lineTo(this.x + 27, this.y + 27);
        ctx.stroke();

        ctx.strokeStyle = "#192a56";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(this.x + 19, this.y + 14);
        ctx.lineTo(this.x + 23, this.y + 16);
        ctx.moveTo(this.x + 16, this.y + 18);
        ctx.lineTo(this.x + 21, this.y + 20);
        ctx.moveTo(this.x + 13, this.y + 22);
        ctx.lineTo(this.x + 18, this.y + 24);
        ctx.stroke();

        ctx.strokeStyle = "#f39c12";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(this.x + 14, this.y + 28, 3.5, -0.5, Math.PI * 1.1);
        ctx.stroke();

        ctx.strokeStyle = "#273c75";
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(this.x + 16, this.y + 29);
        ctx.lineTo(this.x + 12 + runCycle, this.y + 37);
        ctx.lineTo(this.x + 18 + runCycle, this.y + 44);
        ctx.stroke();

        ctx.fillStyle = "#f1c40f";
        ctx.fillRect(this.x + 18 + runCycle, this.y + 42, 4, 2.5);

        ctx.strokeStyle = "#0abde3";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(this.x + 25, this.y + 21);
        ctx.lineTo(this.x + 32, this.y + 25);
        ctx.lineTo(this.x + 30, this.y + 29);
        ctx.stroke();
        ctx.fillStyle = "#f1c40f";
        ctx.fillRect(this.x + 29, this.y + 28, 3, 2);

        ctx.fillStyle = "#48dbfb";
        ctx.beginPath();
        ctx.moveTo(this.x + 21, this.y + 11);
        ctx.lineTo(this.x + 25, this.y + 3);
        ctx.lineTo(this.x + 42, this.y + 7);
        ctx.lineTo(this.x + 40, this.y + 12);
        ctx.lineTo(this.x + 27, this.y + 13);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#192a56";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "#0abde3";
        ctx.beginPath();
        ctx.moveTo(this.x + 26, this.y + 13);
        ctx.lineTo(this.x + 39, this.y + 13 + jawOpen);
        ctx.lineTo(this.x + 37, this.y + 16 + jawOpen);
        ctx.lineTo(this.x + 25, this.y + 16);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        for (let t = 0; t < 4; t++) {
            ctx.fillRect(this.x + 29 + t * 3, this.y + 11.5, 1.5, 2);
        }

        ctx.fillStyle = "#f1c40f";
        ctx.fillRect(this.x + 27, this.y + 6, 3, 2.5);
    },

    hotpants: function drawHotPants() {
        const gallop = this.isJumping ? -3 : Math.sin(spinAngle * 2.5) * 4;

        ctx.fillStyle = "#2d3436";
        ctx.beginPath();
        ctx.moveTo(this.x + 2, this.y + 24);
        ctx.quadraticCurveTo(this.x - 10, this.y + 26 + gallop * 0.5, this.x - 6, this.y + 36);
        ctx.lineTo(this.x + 4, this.y + 28);
        ctx.fill();

        ctx.strokeStyle = "#b2bec3";
        ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(this.x + 7, this.y + 33);
        ctx.lineTo(this.x + 3 - gallop, this.y + 44);
        ctx.moveTo(this.x + 27, this.y + 33);
        ctx.lineTo(this.x + 33 + gallop, this.y + 43);
        ctx.stroke();

        ctx.fillStyle = "#2d3436";
        ctx.fillRect(this.x + 1 - gallop, this.y + 42, 4, 3);
        ctx.fillRect(this.x + 31 + gallop, this.y + 41, 4, 3);

        ctx.fillStyle = "#dfe6e9";
        ctx.beginPath();
        ctx.ellipse(this.x + 17, this.y + 29, 15, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#636e72";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "#dfe6e9";
        ctx.beginPath();
        ctx.moveTo(this.x + 26, this.y + 27);
        ctx.lineTo(this.x + 33, this.y + 13);
        ctx.lineTo(this.x + 42, this.y + 20);
        ctx.lineTo(this.x + 38, this.y + 24);
        ctx.lineTo(this.x + 31, this.y + 31);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#2d3436";
        ctx.beginPath();
        ctx.moveTo(this.x + 32, this.y + 13);
        ctx.lineTo(this.x + 25, this.y + 21);
        ctx.lineTo(this.x + 29, this.y + 23);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "#8d6e63";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(this.x + 21, this.y + 23);
        ctx.lineTo(this.x + 25, this.y + 35);
        ctx.moveTo(this.x + 34, this.y + 16);
        ctx.lineTo(this.x + 40, this.y + 21);
        ctx.stroke();

        ctx.fillStyle = "#81ecec";
        ctx.beginPath();
        ctx.moveTo(this.x + 13, this.y + 22);
        ctx.lineTo(this.x + 6, this.y + 31);
        ctx.lineTo(this.x + 12, this.y + 31);
        ctx.fill();

        ctx.fillStyle = "#d1ccc0";
        ctx.fillRect(this.x + 9, this.y + 17, 6, 6);
        ctx.strokeStyle = "#636e72";
        ctx.lineWidth = 0.8;
        ctx.strokeRect(this.x + 9, this.y + 17, 6, 6);

        ctx.fillStyle = "#e84393";
        ctx.beginPath();
        ctx.moveTo(this.x + 17, this.y + 21);
        ctx.lineTo(this.x + 21, this.y + 31);
        ctx.lineTo(this.x + 18, this.y + 32);
        ctx.lineTo(this.x + 14, this.y + 23);
        ctx.fill();

        ctx.fillStyle = "#fd79a8";
        ctx.fillRect(this.x + 16, this.y + 11, 8, 11);

        ctx.fillStyle = "#dfe6e9";
        ctx.fillRect(this.x + 21, this.y + 13, 6, 3);

        ctx.fillStyle = "#f1c40f";
        ctx.fillRect(this.x + 16, this.y + 19, 8, 2);
        ctx.fillRect(this.x + 21, this.y + 13, 2.5, 2.5);

        ctx.fillStyle = "#fd79a8";
        ctx.fillRect(this.x + 16, this.y + 6, 4, 5);

        ctx.fillStyle = "#fad390";
        ctx.beginPath();
        ctx.arc(this.x + 21, this.y + 8, 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#2d3436";
        ctx.beginPath();
        ctx.arc(this.x + 20.5, this.y + 6.5, 5, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(this.x + 21, this.y + 5.5, 6.5, 1.8);

        ctx.fillStyle = "#f1c40f";
        ctx.beginPath();
        ctx.arc(this.x + 22.5, this.y + 5, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(this.x + 19.5, this.y + 0.5, 2, 2);
    },

    wildhunt: function drawWildHunt() {
        const gallop = this.isJumping ? -3.5 : Math.sin(spinAngle * 2.6) * 4.5;
        const smoke = Math.sin(spinAngle * 3.2) * 2.5;

        ctx.fillStyle = "#111215";
        ctx.beginPath();
        ctx.moveTo(this.x + 5, this.y + 23);
        ctx.quadraticCurveTo(this.x - 10, this.y + 18 + smoke, this.x - 20, this.y + 26 - smoke);
        ctx.lineTo(this.x - 15, this.y + 31 + smoke);
        ctx.lineTo(this.x - 22, this.y + 36 - smoke);
        ctx.quadraticCurveTo(this.x - 8, this.y + 37, this.x + 7, this.y + 29);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "#0d0e11";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(this.x + 10, this.y + 32);
        ctx.lineTo(this.x + 14 + gallop, this.y + 44);
        ctx.moveTo(this.x + 26, this.y + 32);
        ctx.lineTo(this.x + 22 - gallop, this.y + 44);
        ctx.stroke();

        ctx.save();
        ctx.translate(this.x + 16, this.y + 16);
        ctx.rotate(-0.62);

        ctx.fillStyle = "#18191c";
        ctx.fillRect(11, -1.5, 11, 3);
        ctx.fillRect(14, -3, 1.5, 6);
        ctx.fillRect(18, -3, 1.5, 6);
        ctx.beginPath();
        ctx.arc(22.5, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#636e72";
        ctx.beginPath();
        ctx.moveTo(9, -6);
        ctx.lineTo(12, -3);
        ctx.lineTo(12, 3);
        ctx.lineTo(9, 6);
        ctx.lineTo(7, 2);
        ctx.lineTo(7, -2);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#2d3436";
        ctx.beginPath();
        ctx.moveTo(8, -3.5);
        ctx.lineTo(-22, -4);
        ctx.lineTo(-27, 0);
        ctx.lineTo(-22, 4);
        ctx.lineTo(8, 3.5);
        ctx.closePath();
        ctx.fill();

        const glassColors = ["#c0392b", "#e67e22", "#8e44ad", "#d63031", "#f1c40f"];
        for (let g = 0; g < 5; g++) {
            ctx.fillStyle = glassColors[g];
            ctx.fillRect(-19 + g * 5.2, -2.2, 4, 4.4);
        }
        ctx.strokeStyle = "#1e272e";
        ctx.lineWidth = 0.9;
        ctx.strokeRect(-20, -2.5, 27, 5);
        ctx.restore();

        ctx.fillStyle = "#18191c";
        ctx.beginPath();
        ctx.ellipse(this.x + 18, this.y + 28, 15, 7.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#57606f";
        ctx.beginPath();
        ctx.moveTo(this.x + 24, this.y + 22);
        ctx.lineTo(this.x + 32, this.y + 24);
        ctx.lineTo(this.x + 30, this.y + 31);
        ctx.lineTo(this.x + 22, this.y + 29);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#2f3542";
        ctx.lineWidth = 0.8;
        ctx.stroke();

        ctx.fillStyle = "#18191c";
        ctx.beginPath();
        ctx.moveTo(this.x + 27, this.y + 25);
        ctx.lineTo(this.x + 32, this.y + 14);
        ctx.lineTo(this.x + 39, this.y + 17);
        ctx.lineTo(this.x + 33, this.y + 30);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#0d0e11";
        ctx.beginPath();
        ctx.moveTo(this.x + 31, this.y + 16);
        ctx.lineTo(this.x + 28, this.y + 10 + smoke * 0.5);
        ctx.lineTo(this.x + 34, this.y + 14);
        ctx.fill();

        ctx.fillStyle = "#96281b";
        ctx.beginPath();
        ctx.ellipse(this.x + 35.5, this.y + 15.5, 3.8, 2, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#e74c3c";
        ctx.beginPath();
        ctx.arc(this.x + 35.5, this.y + 15.5, 1.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#22262c";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(this.x + 8, this.y + 32);
        ctx.lineTo(this.x + 3 - gallop, this.y + 44);
        ctx.moveTo(this.x + 28, this.y + 32);
        ctx.lineTo(this.x + 34 + gallop, this.y + 43);
        ctx.stroke();

        ctx.fillStyle = "#18191c";
        ctx.fillRect(this.x + 1 - gallop, this.y + 41, 5, 4);
        ctx.fillRect(this.x + 32 + gallop, this.y + 40, 5, 4);

        ctx.fillStyle = "#141518";
        ctx.beginPath();
        ctx.moveTo(this.x + 15, this.y + 13);
        ctx.quadraticCurveTo(this.x + 6, this.y + 18 + smoke, this.x + 1, this.y + 27 - smoke);
        ctx.lineTo(this.x + 15, this.y + 28);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#22262c";
        ctx.fillRect(this.x + 15, this.y + 11, 8, 12);
        ctx.strokeStyle = "#57606f";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(this.x + 15, this.y + 13);
        ctx.lineTo(this.x + 23, this.y + 18);
        ctx.moveTo(this.x + 15, this.y + 19);
        ctx.lineTo(this.x + 23, this.y + 19);
        ctx.stroke();

        ctx.fillStyle = "#3d3d3d";
        ctx.fillRect(this.x + 15, this.y + 10.5, 8.5, 2.5);

        ctx.fillStyle = "#d7ccc8";
        ctx.beginPath();
        ctx.arc(this.x + 19.5, this.y + 7.5, 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#3b2316";
        ctx.beginPath();
        ctx.arc(this.x + 19, this.y + 7, 5.2, Math.PI * 0.9, Math.PI * 0.1);
        ctx.lineTo(this.x + 23.5, this.y + 13);
        ctx.lineTo(this.x + 21.5, this.y + 9);
        ctx.lineTo(this.x + 18, this.y + 10);
        ctx.lineTo(this.x + 16, this.y + 14.5);
        ctx.lineTo(this.x + 13.5, this.y + 12);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#2c1608";
        ctx.fillRect(this.x + 19.5, this.y + 6.5, 3.5, 0.9);
        ctx.fillStyle = "#c0392b";
        ctx.fillRect(this.x + 21, this.y + 7.5, 1.5, 1.3);
    },

    john: function drawJohn() {
        SKIN_DRAWERS.dino.call(this);
    }
};

const player = {
    x: 60,
    y: PLAYER_START_Y,
    width: PLAYER_WIDTH,
    height: PLAYER_HEIGHT,
    velocityY: 0,
    gravity: GRAVITY,
    isJumping: false,
    jump() {
        if (!this.isJumping) {
            this.velocityY = JUMP_VELOCITY;
            this.isJumping = true;
            spawnJumpParticles();
        }
    },
    update() {
        this.y += this.velocityY;
        if (this.y + this.height < GROUND_Y) {
            this.velocityY += this.gravity;
        } else {
            this.y = GROUND_Y - this.height;
            this.velocityY = 0;
            this.isJumping = false;
        }
        spinAngle += 0.15 * (gameSpeed / BASE_SPEED);
    },
    draw() {
        ctx.save();
        const drawer = SKIN_DRAWERS[currentCharacter] || SKIN_DRAWERS.dino;
        drawer.call(this);
        ctx.restore();
    }
};

function drawPlayerAt(x, y, skin, alpha) {
    const savedX = player.x;
    const savedY = player.y;
    const savedSkin = currentCharacter;
    const savedAlpha = ctx.globalAlpha;

    player.x = x;
    player.y = y;
    currentCharacter = SKIN_DRAWERS[skin] ? skin : "dino";
    ctx.globalAlpha = alpha;

    try {
        player.draw();
    } finally {
        player.x = savedX;
        player.y = savedY;
        currentCharacter = savedSkin;
        ctx.globalAlpha = savedAlpha;
    }
}

function initBackground() {
    skyDunes = [];
    farDunes = [];
    nearDunes = [];
    windLines = [];
    for (let i = 0; i < 6; i++) {
        skyDunes.push(new Dune("sky", i * 160));
        farDunes.push(new Dune("far", i * 150));
        nearDunes.push(new Dune("near", i * 140));
    }
    for (let i = 0; i < 5; i++) {
        windLines.push({
            x: Math.random() * CANVAS_W,
            y: Math.random() * 170 + 10,
            len: Math.random() * 40 + 20,
            speed: Math.random() * 3 + 2
        });
    }
}

function drawBackground() {
    if (currentMap === "devils") {
        ctx.fillStyle = "#f7ca84";
        ctx.fillRect(0, 0, CANVAS_W, GROUND_Y);
        ctx.fillStyle = "#ff793f";
        ctx.beginPath();
        ctx.arc(680, 70, 32, 0, Math.PI * 2);
        ctx.fill();
    } else if (currentMap === "sandiego") {
        ctx.fillStyle = "#70a1ff";
        ctx.fillRect(0, 0, CANVAS_W, GROUND_Y);
        ctx.fillStyle = "#ffeaa7";
        ctx.beginPath();
        ctx.arc(680, 55, 28, 0, Math.PI * 2);
        ctx.fill();
    } else {
        ctx.fillStyle = "#ced6e0";
        ctx.fillRect(0, 0, CANVAS_W, GROUND_Y);
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(680, 60, 24, 0, Math.PI * 2);
        ctx.fill();
    }

    [skyDunes, farDunes, nearDunes].forEach((layerArr, idx) => {
        const layerName = idx === 0 ? "sky" : idx === 1 ? "far" : "near";
        layerArr.forEach(d => {
            d.update();
            d.draw();
        });
        if (layerArr.length > 0 && layerArr[0].x + layerArr[0].width < 0) {
            layerArr.shift();
            layerArr.push(new Dune(layerName));
        }
    });

    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = 2;
    windLines.forEach(w => {
        w.x -= w.speed * (gameSpeed / BASE_SPEED);
        if (w.x + w.len < 0) {
            w.x = CANVAS_W + 20;
            w.y = Math.random() * 170 + 10;
        }
        ctx.beginPath();
        ctx.moveTo(w.x, w.y);
        ctx.lineTo(w.x + w.len, w.y);
        ctx.stroke();
    });

    if (currentMap === "devils") {
        ctx.fillStyle = "#c07d34";
    } else if (currentMap === "sandiego") {
        ctx.fillStyle = "#f6e58d";
    } else {
        ctx.fillStyle = "#dfe4ea";
    }
    ctx.fillRect(0, GROUND_Y, CANVAS_W, CANVAS_H - GROUND_Y);

    ctx.strokeStyle = "#755a2f";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(CANVAS_W, GROUND_Y);
    ctx.stroke();
}

function checkCollision(p, obs) {
    const pad = 5;
    return (
        p.x + pad < obs.x + obs.width - pad &&
        p.x + p.width - pad > obs.x + pad &&
        p.y + pad < obs.y + obs.height - pad &&
        p.y + p.height - pad > obs.y + pad
    );
}

function drawUI() {
    ctx.fillStyle = "#5c3619";
    ctx.font = "bold 18px Courier New";

    ctx.textAlign = "left";
    ctx.fillText(`PILOT: ${playerNickname}`, 20, 32);

    ctx.textAlign = "right";
    const formattedScore = String(Math.floor(score)).padStart(5, "0");
    const formattedHigh = String(Math.floor(highScore)).padStart(5, "0");
    ctx.fillText(`HI ${formattedHigh}  ${formattedScore}`, CANVAS_W - 20, 32);

    if (isMultiplayer && isGameOver) {
        ctx.textAlign = "center";
        ctx.font = "bold 13px Courier New";

        if (iAmDead) {
            ctx.fillStyle = "#c0392b";
            ctx.fillText("ТЫ ВЫБЫЛ", CANVAS_W / 2, 32);
        } else if (opponentDead) {
            ctx.fillStyle = "#c0392b";
            ctx.fillText(`${opponentData ? opponentData.name : "СОПЕРНИК"}: ВЫБЫЛ`, CANVAS_W / 2, 32);
        }
    } else if (isMultiplayer && opponentData) {
        ctx.textAlign = "center";
        ctx.font = "bold 13px Courier New";
        ctx.fillStyle = "#1abc9c";
        ctx.fillText(`${opponentData.name}: ${Math.floor(opponentData.score || 0)}`, CANVAS_W / 2, 32);
    }

    if (isGameOver) {
        ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        ctx.fillStyle = "#fffaf0";
        ctx.textAlign = "center";
        ctx.font = "bold 32px Courier New";
        ctx.fillText("GAME OVER", CANVAS_W / 2, 110);

        ctx.font = "bold 16px Courier New";

        if (isMultiplayer) {
            ctx.fillText(`ГОЛОСОВ ЗА РЕСТАРТ: ${mpVotes}/${MP_MAX_PLAYERS}`, CANVAS_W / 2, 145);
            ctx.fillText("ПРОБЕЛ / КЛИК — проголосовать", CANVAS_W / 2, 170);
        } else {
            ctx.fillText(`${playerNickname}, нажмите ПРОБЕЛ или КЛИК для рестарта`, CANVAS_W / 2, 145);
        }
    }
}

function spawnSharedObstacle() {
    if (!isMultiplayer || !currentRoomId || !db || !isRoomCreator) return;
    const variant = seededRandom();
    let w, h;
    if (variant < 0.4) { w = 22; h = 38; }
    else if (variant < 0.8) { w = 34; h = 46; }
    else { w = 48; h = 30; }

    const id = "o" + (mpObstacleSeq++) + "_" + Date.now();
    db.ref(`rooms/${currentRoomId}/obstacles/${id}`).set({
        x: CANVAS_W + 20,
        w: w,
        h: h
    });
}

function pushSharedObstaclePositions() {
    if (!isMultiplayer || !currentRoomId || !db || !isRoomCreator) return;
    const now = Date.now();
    if (now - lastSharedPush < 60) return;
    lastSharedPush = now;

    const updates = {};
    let changed = false;
    sharedObstacles.forEach((o) => {
        if (!o._id) return;
        if (typeof o.width !== "number" || typeof o.height !== "number") return;
        const nx = Math.round(o.x);
        if (o._pushedX !== nx) {
            o._pushedX = nx;
            updates[`rooms/${currentRoomId}/obstacles/${o._id}/x`] = nx;
            updates[`rooms/${currentRoomId}/obstacles/${o._id}/w`] = o.width;
            updates[`rooms/${currentRoomId}/obstacles/${o._id}/h`] = o.height;
            changed = true;
        }
    });
    if (!changed) return;
    try {
        db.ref().update(updates);
    } catch (err) {
        console.error("Ошибка pushSharedObstaclePositions:", err);
    }
}

function resetGame(keepSeed = false) {
    if (animationId) cancelAnimationFrame(animationId);
    lastFrameTime = 0;
    score = 0;
    gameSpeed = BASE_SPEED;
    isGameOver = false;
    obstacles = [];
    sharedObstacles = [];
    particles = [];
    spawnTimer = 0;
    nextSpawnInterval = 80;
    spinAngle = 0;
    mpSyncTimer = 0;
    lastSharedPush = 0;
    if (!keepSeed) seedValue = Math.random() * 10000;
    player.y = PLAYER_START_Y;
    player.velocityY = 0;
    player.isJumping = false;
    initBackground();
    animationId = requestAnimationFrame(gameLoop);
}

function gameLoop(timestamp) {
    if (!isGameStarted) {
        animationId = null;
        return;
    }

    try {
        if (!timestamp) timestamp = performance.now();
        const dt = lastFrameTime ? Math.min(timestamp - lastFrameTime, 100) : 16;
        lastFrameTime = timestamp;

        ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
        drawBackground();

        const dtFactor = dt / 16.67;

        if (!isGameOver) {
            player.update();

            score += SCORE_RATE * (gameSpeed / BASE_SPEED) * dtFactor;
            gameSpeed = BASE_SPEED + Math.floor(score / 100) * 0.4;

            if (isMultiplayer) {
                if (isRoomCreator) {
                    spawnTimer += dtFactor;
                    if (spawnTimer >= nextSpawnInterval) {
                        spawnSharedObstacle();
                        spawnTimer = 0;
                        const rnd = seededRandom();
                        nextSpawnInterval = Math.max(45, Math.floor(rnd * 55 + 65 - gameSpeed * 2));
                    }
                    sharedObstacles.forEach(o => o.update());
                    pushSharedObstaclePositions();
                } else {
                    sharedObstacles.forEach(o => {
                        if (typeof o._targetX === "number") {
                            const diff = o._targetX - o.x;
                            const t = Math.min(1, 0.35 * dtFactor);
                            o.x += diff * t;
                        }
                    });
                }

                for (const o of sharedObstacles) {
                    if (checkCollision(player, o)) {
                        isGameOver = true;
                        if (db && currentRoomId) {
                            db.ref(`rooms/${currentRoomId}/players/${playerNickname}`).update({
                                y: Math.round(player.y),
                                alive: false,
                                score: Math.floor(score)
                            }).catch(err => console.error("Ошибка update player:", err));
                        }
                        saveScoreToLeaderboard(playerNickname, score);
                        if (score > highScore) {
                            highScore = Math.floor(score);
                            localStorage.setItem(highScoreKey(), highScore);
                        }
                        break;
                    }
                }
            } else {
                spawnTimer += dtFactor;
                if (spawnTimer >= nextSpawnInterval) {
                    obstacles.push(new Obstacle());
                    spawnTimer = 0;
                    const rnd = Math.random();
                    nextSpawnInterval = Math.max(45, Math.floor(rnd * 55 + 65 - gameSpeed * 2));
                }

                for (let i = obstacles.length - 1; i >= 0; i--) {
                    obstacles[i].update();
                    if (checkCollision(player, obstacles[i])) {
                        isGameOver = true;
                        saveScoreToLeaderboard(playerNickname, score);
                        if (score > highScore) {
                            highScore = Math.floor(score);
                            localStorage.setItem(highScoreKey(), highScore);
                        }
                    }
                    if (obstacles[i].x + obstacles[i].width < 0) {
                        obstacles.splice(i, 1);
                    }
                }
            }
        }

        if (isMultiplayer) {
            sharedObstacles.forEach(o => o.draw());
        } else {
            obstacles.forEach(obs => obs.draw());
        }

        player.draw();

        if (isMultiplayer && opponentData) {
            drawPlayerAt(
                player.x,
                safeNum(opponentData.y, PLAYER_START_Y),
                opponentData.skin || "dino",
                opponentData.alive ? 0.5 : 0.2
            );

            ctx.fillStyle = "#5c3619";
            ctx.font = "bold 12px Courier New";
            ctx.textAlign = "center";
            ctx.fillText(String(opponentData.name || "?"), player.x + 20, safeNum(opponentData.y, PLAYER_START_Y) - 8);

            mpSyncTimer += dtFactor;
            if (mpSyncTimer >= 3 && db && currentRoomId) {
                mpSyncTimer = 0;
                db.ref(`rooms/${currentRoomId}/players/${playerNickname}`).update({
                    y: Math.round(player.y),
                    alive: !isGameOver,
                    score: Math.floor(score)
                }).catch(err => console.error("Ошибка sync:", err));
            }
        }

        for (let i = particles.length - 1; i >= 0; i--) {
            const pt = particles[i];
            pt.x += pt.vx * dtFactor;
            pt.y += pt.vy * dtFactor;
            pt.life -= dtFactor;
            ctx.fillStyle = "rgba(117, 90, 47, 0.6)";
            ctx.fillRect(pt.x, pt.y, 4, 4);
            if (pt.life <= 0) particles.splice(i, 1);
        }

        drawUI();
    } catch (err) {
        console.error("Ошибка в gameLoop:", err);
    } finally {
        animationId = requestAnimationFrame(gameLoop);
    }
}