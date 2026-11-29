// CONECTA: Historias (momentos) de 24 horas.
// Funciones: publicar foto/video con texto, ver historias de otros,
// mostrar autor, eliminar las propias y actualización en tiempo real.
import { supabase, isConfigured } from "./config.js";

const $ = id => document.getElementById(id);
const toast = message => {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
};

let currentUser = null;
let myName = "Usuario";
let myAvatarPath = null;
let storyFile = null;
let stories = [];
let viewerIndex = 0;
let storiesChannel = null;
let expiryTimer = null;

const initials = name => (name || "?").trim().slice(0, 1).toUpperCase();
const remaining = created => {
  const msLeft = 24 * 60 * 60 * 1000 - (Date.now() - new Date(created).getTime());
  if (msLeft <= 0) return "Expirada";
  const hours = Math.floor(msLeft / 3600000);
  const minutes = Math.floor((msLeft % 3600000) / 60000);
  return hours > 0 ? `Quedan ${hours} h ${minutes} min` : `Quedan ${minutes} min`;
};

async function signedUrl(path) {
  const { data } = await supabase.storage.from("conecta-media").createSignedUrl(path, 3600);
  return data?.signedUrl || null;
}

async function start() {
  // El compositor debe abrirse aunque Supabase no esté configurado, para que
  // la interfaz sea utilizable; el aviso de configuración aparece al publicar.
  if (!$("storiesRail")) return;

  if (isConfigured) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return; // app.js redirige al login
    currentUser = session.user;
  }

  // Los botones funcionan siempre, con o sin Supabase configurado.
  $("storyCreateBtn")?.addEventListener("click", openComposer);
  $("storyCancelBtn")?.addEventListener("click", closeComposer);
  $("storyPublishBtn")?.addEventListener("click", publishStory);
  $("storyCloseBtn")?.addEventListener("click", closeViewer);
  $("storyDeleteBtn")?.addEventListener("click", deleteCurrentStory);
  $("storyMediaInput")?.addEventListener("change", event => {
    storyFile = event.target.files?.[0] || null;
    if ($("storyFileName")) $("storyFileName").textContent = storyFile ? storyFile.name : "";
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeViewer();
  });

  if (!currentUser) return; // Sin Supabase configurado, solo interfaz.

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, avatar_path")
    .eq("id", currentUser.id)
    .maybeSingle();

  myName = profile?.display_name || currentUser.user_metadata?.display_name || "Usuario";
  myAvatarPath = profile?.avatar_path || null;

  await loadStories();

  // Actualización automática en tiempo real.
  storiesChannel = supabase
    .channel("conecta-historias")
    .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => loadStories())
    .subscribe();

  // Comprueba cada minuto si ya expiró alguna historia (desaparición a las 24 h).
  expiryTimer = setInterval(() => {
    const before = stories.length;
    stories = stories.filter(story => new Date(story.expires_at) > new Date());
    if (stories.length !== before) renderRail();
  }, 60000);
}

function openComposer() {
  $("storyComposer").classList.remove("hidden");
  $("storyComposer").scrollIntoView({ behavior: "smooth", block: "nearest" });
  $("storyText").focus();
}

function closeComposer() {
  $("storyComposer").classList.add("hidden");
  $("storyText").value = "";
  $("storyMediaInput").value = "";
  $("storyFileName").textContent = "";
  storyFile = null;
}

async function publishStory() {
  if (!isConfigured || !currentUser) {
    return toast("Configura Supabase en js/config.js y ejecuta supabase/historias.sql para publicar historias.");
  }
  const content = $("storyText")?.value.trim() || "";
  if (!content && !storyFile) return toast("Escribe un texto o agrega una foto o video para tu historia.");
  if (storyFile && storyFile.size > 50 * 1024 * 1024) return toast("El archivo supera el límite de 50 MB.");

  const button = $("storyPublishBtn");
  button.disabled = true;
  button.textContent = "Publicando...";

  try {
    let media_path = null;
    let media_type = null;

    if (storyFile) {
      const ext = storyFile.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "");
      media_path = `${currentUser.id}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("conecta-media")
        .upload(media_path, storyFile, { contentType: storyFile.type, upsert: false });
      if (uploadError) throw uploadError;
      media_type = storyFile.type.startsWith("video/") ? "video" : "image";
    }

    const { error } = await supabase.from("stories").insert({
      user_id: currentUser.id,
      content,
      media_path,
      media_type,
      visibility: $("storyVisibility")?.value || "public"
    });
    if (error) throw error;

    closeComposer();
    toast("¡Tu historia está publicada! Desaparecerá en 24 horas.");
    await loadStories();
  } catch (error) {
    toast(error.message || "No se pudo publicar la historia.");
  } finally {
    button.disabled = false;
    button.textContent = "Publicar historia";
  }
}

async function loadStories() {
  const { data, error } = await supabase
    .from("stories")
    .select("id,user_id,content,media_path,media_type,created_at,expires_at,profiles(display_name)")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    console.warn("No se pudieron cargar las historias:", error.message);
    return;
  }

  stories = data || [];
  renderRail();
}

async function renderRail() {
  const rail = $("storiesRail");
  if (!rail) return;
  rail.innerHTML = "";

  const create = document.createElement("button");
  create.className = "story story-create";
  create.id = "storyCreateBtn";
  create.title = "Crear historia";
  create.innerHTML = '<span class="story-plus">＋</span><small>Crear historia</small>';
  create.addEventListener("click", openComposer);
  rail.append(create);

  for (const story of stories) {
    const author = story.profiles?.display_name || "Usuario CONECTA";
    const isMine = story.user_id === currentUser.id;
    const bubble = document.createElement("button");
    bubble.className = "story" + (isMine ? " mine" : "");

    if (story.media_type === "image" && story.media_path) {
      const url = await signedUrl(story.media_path);
      if (url) {
        const img = document.createElement("img");
        img.src = url;
        img.alt = "Historia de " + author;
        bubble.append(img);
      }
    }

    const label = document.createElement("small");
    label.textContent = isMine ? "Tu historia" : author;
    bubble.append(label);
    bubble.addEventListener("click", () => openViewer(stories.indexOf(story)));
    rail.append(bubble);
  }
}

async function openViewer(index) {
  viewerIndex = index;
  const story = stories[index];
  if (!story) return;

  // Registra mi vista de la historia y notifica al autor (si no soy yo).
  if (story.user_id !== currentUser.id) {
    await supabase.from("story_views").upsert({ story_id: story.id, viewer_id: currentUser.id });
    await supabase.rpc("notify", {
      target: story.user_id, kind: "story_view", actor: currentUser.id,
      payload: { story_id: story.id, viewer: myName }
    });
  }

  const stage = $("storyStage");
  stage.innerHTML = "";

  if (story.media_type === "video" && story.media_path) {
    signedUrl(story.media_path).then(url => {
      if (!url) return;
      const video = document.createElement("video");
      video.src = url;
      video.controls = true;
      video.autoplay = true;
      video.playsInline = true;
      stage.append(video);
    });
  } else if (story.media_type === "image" && story.media_path) {
    signedUrl(story.media_path).then(url => {
      if (!url) return;
      const img = document.createElement("img");
      img.src = url;
      img.alt = "Historia";
      stage.append(img);
    });
  } else {
    stage.innerHTML = '<div class="story-text-only"></div>';
    stage.querySelector(".story-text-only").textContent = story.content || "";
  }

  $("storyViewAuthor").textContent =
    story.user_id === currentUser.id ? "Tu historia" : `Historia de ${story.profiles?.display_name || "Usuario CONECTA"}`;
  $("storyViewText").textContent = story.content || "";
  $("storyViewTime").textContent =
    new Date(story.created_at).toLocaleString("es-SV") + " · " + remaining(story.created_at);
  $("storyDeleteBtn").classList.toggle("hidden", story.user_id !== currentUser.id);

  $("storyViewer").classList.remove("hidden");
}

function closeViewer() {
  $("storyViewer").classList.add("hidden");
  $("storyStage").innerHTML = "";
}

async function deleteCurrentStory() {
  const story = stories[viewerIndex];
  if (!story || story.user_id !== currentUser.id) return;
  if (!confirm("¿Quieres eliminar esta historia?")) return;

  const { error } = await supabase.from("stories").delete().eq("id", story.id);
  if (error) return toast(error.message);

  if (story.media_path) {
    await supabase.storage.from("conecta-media").remove([story.media_path]);
  }
  toast("Historia eliminada.");
  closeViewer();
  await loadStories();
}

start();

// Limpia suscripciones al salir de la página.
window.addEventListener("beforeunload", () => {
  storiesChannel?.unsubscribe?.();
  clearInterval(expiryTimer);
});
