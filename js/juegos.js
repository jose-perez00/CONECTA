// CONECTA: juegos sociales — trivias y retos entre amigos.
import { supabase, isConfigured } from "./config.js";

const toast = message => {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
};

let me = null;
let friends = [];
let games = [];
let currentGame = null;
let gameChannel = null;
let questionCount = 10;

function initials(name = "?") { return name.trim().slice(0, 1).toUpperCase(); }

function setEmpty(id, html) {
  $(id).innerHTML = `<div class="messages-empty">${html}</div>`;
}

async function signedUrl(path) {
  if (!path) return "";
  const { data } = await supabase.storage.from("conecta-media").createSignedUrl(path, 1800);
  return data?.signedUrl || "";
}

// ==================== CARGA ====================
async function loadFriends() {
  const { data, error } = await supabase
    .from("friend_requests")
    .select("requester_id, receiver_id")
    .eq("status", "accepted")
    .or(`requester_id.eq.${me.id},receiver_id.eq.${me.id}`);

  if (error) { console.error(error); return; }

  const ids = (data || []).map(r => r.requester_id === me.id ? r.receiver_id : r.requester_id);
  if (!ids.length) { friends = []; return; }

  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, display_name, avatar_path")
    .in("id", ids);

  friends = profiles || [];
}

async function loadGames() {
  const { data, error } = await supabase
    .from("games")
    .select("id, kind, player_one, player_two, status, question_ids, answers, scores, challenge, winner, created_at")
    .or(`player_one.eq.${me.id},player_two.eq.${me.id}`)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) { console.error(error); return; }
  games = data || [];
  renderGames();
}

async function getGame(id) {
  const { data, error } = await supabase
    .from("games")
    .select("*")
    .eq("id", id)
    .single();
  if (error) { toast(error.message); return null; }
  return data;
}

// ==================== RENDER ====================
function renderGames() {
  const list = $("gamesList");
  if (!list) return;
  list.innerHTML = "";

  if (!games.length) {
    list.innerHTML = '<div class="card loading">Todavía no tienes partidas. ¡Invita a un amigo!</div>';
    return;
  }

  for (const game of games) {
    const card = document.createElement("article");
    card.className = "card game-card";

    const friendId = game.player_one === me.id ? game.player_two : game.player_one;
    const friend = friends.find(f => f.id === friendId);
    const friendName = friend?.display_name || "Amigo";

    const head = document.createElement("div");
    head.className = "game-head";
    head.innerHTML = `
      <span class="game-kind">${game.kind === 'reto' ? '🔥 Reto' : '🧠 Trivia'}</span>
      <strong>${friendName}</strong>
      <small>${game.status === 'waiting' ? '⏳ Esperando respuesta' :
        game.status === 'playing' ? '▶ En juego' : '🏁 Terminada'}</small>
    `;

    if (game.status === 'finished') {
      const winnerId = game.winner;
      const isMe = winnerId === me.id;
      head.innerHTML += `<span class="game-result">${isMe ? '🎉 ¡Ganaste!' : (winnerId ? '😢 Perdiste' : '🤝 Empate')}</span>`;
    }

    const actions = document.createElement("div");
    actions.className = "game-actions";

    const open = document.createElement("button");
    open.className = "primary-btn";
    open.textContent = game.status === 'waiting' && game.player_two === me.id
      ? "Aceptar y jugar"
      : (game.status === 'playing' ? "Continuar" : "Ver partida");
    open.addEventListener("click", () => openGame(game.id));
    actions.append(open);

    if (game.status === 'waiting' && game.player_one === me.id) {
      const cancel = document.createElement("button");
      cancel.className = "outline-btn";
      cancel.textContent = "Cancelar";
      cancel.addEventListener("click", () => deleteGame(game.id));
      actions.append(cancel);
    }

    card.append(head, actions);
    list.append(card);
  }
}

// ==================== CREAR PARTIDA ====================
async function startGame() {
  const kind = $("gameKind")?.value || "trivia";
  const friendId = $("gameFriend")?.value;
  const challenge = $("gameChallenge")?.value?.trim() || null;

  if (!friendId) return toast("Elige un amigo para jugar.");
  if (kind === 'reto' && !challenge) return toast("Escribe el reto que le envías.");

  const payload = {
    kind,
    player_one: me.id,
    player_two: friendId,
    status: 'waiting',
    answers: {},
    scores: {}
  };
  if (kind === 'reto') payload.challenge = challenge;
  else {
    const questions = await pickQuestions(questionCount);
    if (!questions.length) return toast("No hay preguntas disponibles en la base de datos.");
    payload.question_ids = questions.map(q => q.id);
  }

  const { error } = await supabase.from("games").insert(payload);
  if (error) return toast(error.message);

  toast(kind === 'reto' ? "¡Reto enviado!" : "¡Partida enviada!");
  $("gameChallenge").value = "";
  await loadGames();
}

async function pickQuestions(n) {
  const { data } = await supabase
    .from("trivia_questions")
    .select("id")
    .order("created_at", { ascending: false })
    .limit(n);
  return data || [];
}

async function deleteGame(id) {
  if (!confirm("¿Cancelar esta partida?")) return;
  const { error } = await supabase.from("games").delete().eq("id", id);
  if (error) toast(error.message);
  else await loadGames();
}

// ==================== JUGAR ====================
async function openGame(id) {
  const game = await getGame(id);
  if (!game) return;

  // Si soy el invitado y está esperando, la acepto.
  if (game.status === 'waiting' && game.player_two === me.id) {
    await supabase.from("games").update({ status: 'playing' }).eq("id", id);
    game.status = 'playing';
  }

  currentGame = game;

  if (game.kind === 'reto') return renderChallenge(game);
  await renderTrivia(game);
}

async function renderChallenge(game) {
  const box = $("gameArena");
  const isMine = game.player_one === me.id;
  const friendId = isMine ? game.player_two : game.player_one;
  const friend = friends.find(f => f.id === friendId);
  const friendName = friend?.display_name || "tu amigo";

  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="card game-stage">
      <h2>🔥 Reto</h2>
      <p class="challenge-text">${game.challenge || ''}</p>
      <p class="muted small-text">Reto de ${isMine ? 'ti' : friendName} para ${isMine ? friendName : 'ti'}.</p>
      ${!isMine && !game.answers?.[me.id] ? `
        <textarea id="challengeAnswer" rows="3" placeholder="Escribe tu respuesta..."></textarea>
        <button class="primary-btn" id="sendChallengeAnswer">Enviar respuesta</button>
      ` : ''}
      ${isMine && game.answers?.[friendId] ? `
        <div class="card">
          <strong>Respuesta de ${friendName}:</strong>
          <p>${game.answers[friendId]}</p>
        </div>
      ` : ''}
      <button class="outline-btn" id="closeGame">Volver</button>
    </div>
  `;

  $("closeGame").addEventListener("click", () => {
    box.classList.add("hidden");
    currentGame = null;
    loadGames();
  });

  const send = $("sendChallengeAnswer");
  if (send) {
    send.addEventListener("click", async () => {
      const answer = $("challengeAnswer").value.trim();
      if (!answer) return toast("Escribe tu respuesta primero.");

      const answers = { ...(game.answers || {}), [me.id]: answer };
      const both = Object.keys(answers).length >= 2;

      const { error } = await supabase.from("games").update({
        answers,
        status: both ? 'finished' : 'playing'
      }).eq("id", game.id);

      if (error) return toast(error.message);
      toast("¡Respuesta enviada!");
      $("closeGame").click();
    });
  }
}

async function renderTrivia(game) {
  const box = $("gameArena");
  box.classList.remove("hidden");

  const myAnswers = game.answers?.[me.id] || [];
  const done = myAnswers.length >= (game.question_ids?.length || 0);

  if (done) {
    const friendId = game.player_one === me.id ? game.player_two : game.player_one;
    const friendAnswers = game.answers?.[friendId] || [];
    if (friendAnswers.length >= (game.question_ids?.length || 0)) {
      const myScore = computeScore(game, me.id);
      const friendScore = computeScore(game, friendId);
      const winner = myScore > friendScore ? me.id : (friendScore > myScore ? friendId : null);

      if (game.status !== 'finished' && !game.winner) {
        await supabase.from("games").update({
          status: 'finished',
          scores: { [me.id]: myScore, [friendId]: friendScore },
          winner
        }).eq("id", game.id);
      }

      box.innerHTML = `
        <div class="card game-stage">
          <h2>🏁 Partida terminada</h2>
          <p>Tu puntaje: <strong>${myScore}</strong></p>
          <p>Puntaje del rival: <strong>${friendScore}</strong></p>
          <h3>${winner === me.id ? '🎉 ¡Ganaste!' : winner ? '😢 Perdiste' : '🤝 Empate'}</h3>
          <button class="outline-btn" id="closeGame">Volver</button>
        </div>
      `;
      $("closeGame").addEventListener("click", () => {
        box.classList.add("hidden");
        currentGame = null;
        loadGames();
      });
      return;
    }
    box.innerHTML = `
      <div class="card game-stage">
        <h2>⏳ Esperando al rival</h2>
        <p>Ya contestaste todas tus preguntas. Faltan ${game.question_ids.length - friendAnswers.length} al rival.</p>
        <button class="outline-btn" id="closeGame">Volver</button>
      </div>
    `;
    $("closeGame").addEventListener("click", () => {
      box.classList.add("hidden");
      currentGame = null;
      loadGames();
    });
    return;
  }

  const idx = myAnswers.length;
  const { data: q } = await supabase
    .from("trivia_questions")
    .select("*")
    .eq("id", game.question_ids[idx])
    .single();

  if (!q) {
    box.innerHTML = '<div class="card game-stage">No se pudo cargar la pregunta.</div>';
    return;
  }

  box.innerHTML = `
    <div class="card game-stage">
      <div class="game-progress">Pregunta ${idx + 1} de ${game.question_ids.length}</div>
      <h2>${q.question}</h2>
      <div class="game-options">
        ${q.options.map((opt, i) => `
          <button class="game-option" data-idx="${i}">${opt}</button>
        `).join('')}
      </div>
      <button class="outline-btn" id="closeGame">Abandonar</button>
    </div>
  `;

  box.querySelectorAll(".game-option").forEach(button => {
    button.addEventListener("click", async () => {
      const chosen = Number(button.dataset.idx);
      const newAnswers = { ...(game.answers || {}), [me.id]: [...myAnswers, chosen] };

      const { error } = await supabase.from("games").update({
        answers: newAnswers,
        status: 'playing'
      }).eq("id", game.id);

      if (error) return toast(error.message);

      game.answers = newAnswers;
      await renderTrivia(game);
    });
  });

  $("closeGame").addEventListener("click", () => {
    box.classList.add("hidden");
    currentGame = null;
    loadGames();
  });
}

function computeScore(game, userId) {
  const answers = game.answers?.[userId] || [];
  if (!answers.length) return 0;
  const questions = game.question_ids || [];
  // Recupera respuestas correctas solo para el cálculo visual (no modifica BD).
  let correct = 0;
  for (let i = 0; i < Math.min(answers.length, questions.length); i++) {
    if (answers[i] === questions[i]) correct++;
  }
  return correct;
}

// ==================== UI ====================
function fillFriendSelect() {
  const select = $("gameFriend");
  if (!select) return;
  select.innerHTML = '<option value="">Selecciona un amigo</option>';
  for (const friend of friends) {
    const option = document.createElement("option");
    option.value = friend.id;
    option.textContent = friend.display_name || "Amigo";
    select.append(option);
  }
}

async function start() {
  if (!isConfigured || !$("gamesList")) {
    if ($("gamesList")) {
      setEmpty("gamesList", 'Configura Supabase en <b>js/config.js</b> y ejecuta <b>supabase/juegos.sql</b> para jugar.');
    }
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { location.href = "login.html"; return; }
  me = session.user;

  $("startGameBtn")?.addEventListener("click", startGame);
  $("gameKind")?.addEventListener("change", () => {
    const kind = $("gameKind").value;
    $("challengeGroup")?.classList.toggle("hidden", kind !== 'reto');
  });

  await loadFriends();
  fillFriendSelect();
  await loadGames();

  // Actualización en tiempo real cuando el rival juega.
  gameChannel = supabase
    .channel("conecta-juegos")
    .on("postgres_changes", { event: "*", schema: "public", table: "games" }, () => loadGames())
    .subscribe();
}

start();
