
import { supabase, isConfigured } from "./config.js";

const $ = id => document.getElementById(id);

let me = null;
let conversations = [];
let current = null; // { conversation, friend }
let toastTimer;

function notify(message) {
  const box = $("messagesToast");
  box.textContent = message;
  box.classList.add("show");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), 3000);
}

function initials(name = "?") {
  return name.trim().slice(0, 1).toUpperCase() || "?";
}

function setEmpty(id, message) {
  $(id).innerHTML = `<div class="messages-empty">${message}</div>`;
}

// CARGA DE CONVERSACIONES
async function getProfile(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,display_name,city,avatar_path")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

async function getAvatar(path) {
  if (!path) return "";

  const { data, error } = await supabase
    .storage
    .from("conecta-media")
    .createSignedUrl(path, 1800);

  return error ? "" : data.signedUrl;
}

async function loadConversations() {
  const { data, error } = await supabase
    .from("conversations")
    .select("id,user_one,user_two,created_at")
    .or(`user_one.eq.${me.id},user_two.eq.${me.id}`)
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    return setEmpty("conversationList", "Error: " + error.message);
  }

  conversations = [];

  for (const conversation of data || []) {
    const friendId =
      conversation.user_one === me.id
        ? conversation.user_two
        : conversation.user_one;

    try {
      const profile = await getProfile(friendId);
      if (!profile) continue;

      const { data: lastMessages } = await supabase
        .from("messages")
        .select("content,created_at,sender_id")
        .eq("conversation_id", conversation.id)
        .order("created_at", { ascending: false })
        .limit(1);

      conversations.push({
        ...conversation,
        friend: profile,
        lastMessage: lastMessages?.[0] || null
      });
    } catch (error) {
      console.error("Error cargando perfil de conversación:", error);
    }
  }

  renderConversations();
}

function renderConversations() {
  const container = $("conversationList");
  container.innerHTML = "";

  if (!conversations.length) {
    container.innerHTML =
      '<div class="messages-empty">Todavía no tienes conversaciones. Empieza una desde <a href="amigos.html">Amigos</a>.</div>';
    return;
  }

  for (const item of conversations) {
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "conversation-item" +
      (current?.conversation.id === item.id ? " active" : "");

    const avatarBox = document.createElement("div");
    avatarBox.className = "avatar";

    const meta = document.createElement("div");
    meta.className = "conversation-meta";

    const name = document.createElement("strong");
    name.textContent = item.friend.display_name || "Usuario";

    const preview = document.createElement("small");
    preview.textContent = item.lastMessage
      ? (item.lastMessage.sender_id === me.id ? "Tú: " : "") +
      (item.lastMessage.content || "📷 Foto")
      : "Inicia una conversación";

    meta.append(name, preview);
    button.append(avatarBox, meta);
    button.addEventListener("click", () => openConversation(item.id));
    container.append(button);
  }

  updateAvatarVisuals();
}

async function updateAvatarVisuals() {
  // Avatares con foto real si existen
  const buttons = document.querySelectorAll(".conversation-item");
  let index = 0;

  for (const item of conversations) {
    const button = buttons[index++];
    if (!button) continue;

    const avatarUrl = await getAvatar(item.friend.avatar_path);

    if (avatarUrl) {
      const box = button.querySelector(".avatar");
      box.innerHTML = "";

      const img = document.createElement("img");
      img.src = avatarUrl;
      img.alt = "";
      img.style.cssText =
        "width:100%;height:100%;object-fit:cover;border-radius:50%;";
      box.append(img);
    }
  }

  if (current) await fillChatHeader();
}

// CREAR CONVERSACIÓN
async function createConversation(friendId) {
  const ids = [me.id, friendId].sort();

  const { data: existing, error: findError } = await supabase
    .from("conversations")
    .select("*")
    .eq("user_one", ids[0])
    .eq("user_two", ids[1])
    .maybeSingle();

  if (findError) throw findError;
  if (existing) return existing;

  const { data, error } = await supabase
    .from("conversations")
    .insert({ user_one: ids[0], user_two: ids[1] })
    .select()
    .single();

  if (error) throw error;
  return data;
}

// ABRIR CHAT
async function openConversation(id) {
  const item = conversations.find(c => c.id === id);
  if (!item) return;

  current = { conversation: item, friend: item.friend };

  $("noChat").classList.add("hidden");
  $("chatBox").classList.remove("hidden");

  document.querySelectorAll(".conversation-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.querySelector(".conversation-meta strong")?.textContent ===
      (item.friend.display_name || "Usuario")
    );
  });

  await fillChatHeader();
  await loadMessages();
  subscribeToMessages();
}

async function fillChatHeader() {
  if (!current) return;

  $("chatName").textContent = current.friend.display_name || "Usuario";
  $("chatCity").textContent = current.friend.city || "Conectado a CONECTA";
  $("chatAvatar").textContent = initials(current.friend.display_name);

  const avatarUrl = await getAvatar(current.friend.avatar_path);
  const box = $("chatAvatar");

  if (avatarUrl) {
    box.innerHTML = "";
    const img = document.createElement("img");
    img.src = avatarUrl;
    img.alt = "";
    img.style.cssText =
      "width:100%;height:100%;object-fit:cover;border-radius:50%;";
    box.append(img);
  }
}

// MENSAJES
async function loadMessages() {
  if (!current) return;

  const { data, error } = await supabase
    .from("messages")
    .select("id,content,image_path,sender_id,created_at")
    .eq("conversation_id", current.conversation.id)
    .order("created_at", { ascending: true });

  if (error) {
    console.error(error);
    return notify("Error al cargar mensajes.");
  }

  const list = $("chatMessages");
  list.innerHTML = "";

  if (!data?.length) {
    list.innerHTML =
      '<div class="messages-empty">Aún no hay mensajes. ¡Envía el primero!</div>';
  } else {
    for (const message of data) {
      await renderMessage(message, list);
    }
    list.scrollTop = list.scrollHeight;
  }

  await markMessagesRead();
}

async function renderMessage(message, list) {
  const mine = message.sender_id === me.id;

  const bubble = document.createElement("div");
  bubble.className = `bubble ${mine ? "mine" : "theirs"}`;

  if (message.content) {
    const text = document.createElement("div");
    text.textContent = message.content;
    bubble.append(text);
  }

  if (message.image_path) {
    const imageUrl = await getAvatar(message.image_path);
    if (imageUrl) {
      const img = document.createElement("img");
      img.src = imageUrl;
      img.alt = "Foto enviada";
      img.style.cssText =
        "max-width:230px;max-height:250px;border-radius:12px;margin-top:5px;object-fit:cover;display:block;";
      bubble.append(img);
    }
  }

  const time = document.createElement("small");
  time.textContent = new Date(message.created_at).toLocaleTimeString("es-SV", {
    hour: "2-digit",
    minute: "2-digit"
  });

  bubble.append(time);
  (list || $("chatMessages")).append(bubble);
}

async function sendMessage() {
  if (!current) return;

  const input = $("messageInput");
  const content = input.value.trim();

  if (!content) return;

  $("sendBtn").disabled = true;

  try {
    const { error } = await supabase.from("messages").insert({
      conversation_id: current.conversation.id,
      sender_id: me.id,
      content
    });

    if (error) throw error;

    input.value = "";
    input.style.height = "auto";
    await loadMessages();

  } catch (error) {
    console.error(error);
    notify(error.message || "No se pudo enviar el mensaje.");
  } finally {
    $("sendBtn").disabled = false;
    input.focus();
  }
}

async function markMessagesRead() {
  if (!current) return;

  const { error } = await supabase
    .from("messages")
    .update({ read_at: new Date().toISOString() })
    .eq("conversation_id", current.conversation.id)
    .neq("sender_id", me.id)
    .is("read_at", null);

  if (error) console.error("No se pudieron marcar como leídos:", error);
}

// TIEMPO REAL
function subscribeToMessages() {
  if (!current) return;

  if (window._messagesChannel) {
    supabase.removeChannel(window._messagesChannel);
  }

  window._messagesChannel = supabase
    .channel(`chat-${current.conversation.id}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: `conversation_id=eq.${current.conversation.id}`
      },
      async payload => {
        const message = payload.new;

        if (message.sender_id !== me.id) {
          const list = $("chatMessages");
          const empty = list.querySelector(".messages-empty");
          if (empty) empty.remove();

          await renderMessage(message, list);
          list.scrollTop = list.scrollHeight;
          await markMessagesRead();
        }

        await loadConversations();
      }
    )
    .subscribe();
}

// INICIO
async function init() {
  if (!isConfigured) {
    setEmpty("conversationList", "Configura Supabase en js/config.js antes de usar Mensajes.");
    $("noChat").innerHTML =
      '<div class="placeholder-icon">⚙️</div><h2>Mensajes</h2><p class="muted">Configura Supabase en <b>js/config.js</b> para activar el chat.</p>';
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();

  if (!session) {
    location.href = "login.html";
    return;
  }

  me = session.user;

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", me.id)
    .maybeSingle();

  const name = profile?.display_name ||
    me.user_metadata?.display_name || "Usuario";

  $("sidebarName").textContent = name;
  $("sidebarAvatar").textContent = initials(name);
  $("headerAvatar").textContent = initials(name);

  $("logoutBtn").addEventListener("click", async () => {
    await supabase.auth.signOut();
    location.href = "login.html";
  });

  $("sendBtn").addEventListener("click", sendMessage);

  $("messageInput").addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  });

  $("messageInput").addEventListener("input", event => {
    event.target.style.height = "auto";
    event.target.style.height =
      Math.min(event.target.scrollHeight, 120) + "px";
  });

  await loadConversations();

  // Abrir chat directo si llega ?user=<id>
  const params = new URLSearchParams(location.search);
  const friendId = params.get("user");

  if (friendId && friendId !== me.id) {
    try {
      const conversation = await createConversation(friendId);
      await loadConversations();
      await openConversation(conversation.id);
    } catch (error) {
      console.error(error);
      notify("No se pudo iniciar la conversación.");
    }
  }
}

init().catch(error => {
  console.error(error);
  notify("No se pudo iniciar el módulo de mensajes.");
});

window.addEventListener("beforeunload", () => {
  if (window._messagesChannel) {
    supabase.removeChannel(window._messagesChannel);
  }
});
