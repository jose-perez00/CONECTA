// CONECTA: usuarios conectados.
// Manda un ping cada 30 s (heartbeat) y muestra la lista de personas con
// actividad en los últimos 2 minutos. Se actualiza en tiempo real.
import { supabase, isConfigured } from "./config.js";

const $ = id => document.getElementById(id);
const ONLINE_WINDOW = 2 * 60 * 1000; // 2 minutos de ventana de "conectado"
const PING_INTERVAL = 30 * 1000;     // latido cada 30 segundos

let me = null;
let presenceChannel = null;
let pingTimer = null;
let refreshTimer = null;

const initials = name => (name || "?").trim().slice(0, 1).toUpperCase();

async function signedUrl(path) {
  if (!path) return null;
  const { data } = await supabase.storage.from("conecta-media").createSignedUrl(path, 3600);
  return data?.signedUrl || null;
}

async function ping() {
  if (!me) return;
  const { error } = await supabase.rpc("presence_ping");
  if (error) console.warn("No se pudo enviar el ping de presencia:", error.message);
}

async function loadOnline() {
  const box = $("onlineList");
  if (!box || !me) return;

  const since = new Date(Date.now() - ONLINE_WINDOW).toISOString();
  const { data, error } = await supabase
    .from("presence")
    .select("user_id, last_seen, profiles(display_name, avatar_path)")
    .gte("last_seen", since)
    .order("last_seen", { ascending: false })
    .limit(30);

  if (error) {
    console.warn("No se pudo cargar la lista de conectados:", error.message);
    return;
  }

  const people = data || [];
  const count = $("onlineCount");
  if (count) count.textContent = people.length;

  if (!people.length) {
    box.innerHTML = '<p class="muted small-text">Nadie más está en línea ahora mismo.</p>';
    return;
  }

  box.innerHTML = "";
  for (const person of people) {
    const name = person.profiles?.display_name || "Usuario CONECTA";
    const isMe = person.user_id === me.id;

    const row = document.createElement("div");
    row.className = "online-row" + (isMe ? " me" : "");

    const avatar = document.createElement("div");
    avatar.className = "avatar small";
    avatar.textContent = initials(name);
    const url = await signedUrl(person.profiles?.avatar_path);
    if (url) {
      const img = document.createElement("img");
      img.src = url;
      img.alt = `Foto de ${name}`;
      img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:50%";
      avatar.textContent = "";
      avatar.appendChild(img);
    }

    const info = document.createElement("div");
    const label = document.createElement("strong");
    label.textContent = isMe ? "Tú" : name;
    const status = document.createElement("small");
    status.className = "online-status";
    status.textContent = "● En línea";
    info.append(label, status);

    row.append(avatar, info);
    box.append(row);
  }
}

async function start() {
  if (!isConfigured || !$("onlineList")) return;

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  me = session.user;

  await ping();
  await loadOnline();

  pingTimer = setInterval(ping, PING_INTERVAL);
  refreshTimer = setInterval(loadOnline, 60000);

  // Actualización automática cuando alguien entra o sale.
  presenceChannel = supabase
    .channel("conecta-presencia")
    .on("postgres_changes", { event: "*", schema: "public", table: "presence" }, () => loadOnline())
    .subscribe();

  // Marca la salida al cerrar o recargar la página.
  window.addEventListener("beforeunload", () => {
    supabase.rpc("presence_ping").then(() => { }); // último latido
    presenceChannel?.unsubscribe?.();
    clearInterval(pingTimer);
    clearInterval(refreshTimer);
  });
}

start();
