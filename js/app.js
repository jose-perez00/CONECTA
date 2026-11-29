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
let selectedFile = null;
let feedChannel = null;

const initials = name => (name || "?").trim().slice(0, 1).toUpperCase();

async function start() {
  // La navegación (avatar, menú, salir) debe funcionar aunque Supabase no esté configurado.
  $("logoutBtn")?.addEventListener("click", async () => {
    if (isConfigured) await supabase.auth.signOut();
    location.href = "login.html";
  });
  $("myAvatar")?.addEventListener("click", () => location.href = "perfil.html");
  $("homeBtn")?.addEventListener("click", () => location.href = "index.html");
  document.querySelectorAll('[data-section="profile"]').forEach(button => {
    button.addEventListener("click", () => location.href = "perfil.html");
  });

  if (!isConfigured) {
    const list = $("postsList");
    if (list) list.innerHTML = '<div class="card loading">Configura Supabase en <b>js/config.js</b> y ejecuta <b>supabase/schema.sql</b> para activar las publicaciones.</div>';
    return;
  }

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session) {
    location.href = "login.html";
    return;
  }

  currentUser = session.user;
  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, avatar_path")
    .eq("id", currentUser.id)
    .maybeSingle();

  const name = profile?.display_name || currentUser.user_metadata?.display_name || "Usuario";
  $("sideName").textContent = name;
  $("sideEmail").textContent = currentUser.email || "Conectado a CONECTA";
  $("welcomeTitle").textContent = `Hola, ${name}`;

  ["sideAvatar", "composerAvatar", "myAvatar"].forEach(id => {
    const avatar = $(id);
    if (avatar) avatar.textContent = initials(name);
  });

  if (profile?.avatar_path) {
    const { data } = await supabase.storage.from("conecta-media").createSignedUrl(profile.avatar_path, 3600);
    if (data?.signedUrl) {
      ["sideAvatar", "composerAvatar", "myAvatar"].forEach(id => {
        const avatar = $(id);
        if (!avatar) return;
        const img = document.createElement("img");
        img.src = data.signedUrl;
        img.alt = `Foto de ${name}`;
        img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:50%";
        avatar.textContent = "";
        avatar.appendChild(img);
      });
    }
  }

  $("publishBtn")?.addEventListener("click", publish);
  $("mediaInput")?.addEventListener("change", event => {
    selectedFile = event.target.files?.[0] || null;
    if ($("fileName")) $("fileName").textContent = selectedFile ? selectedFile.name : "";
  });

  await loadPosts();
  feedChannel = supabase
    .channel("conecta-publicaciones-feed")
    .on("postgres_changes", { event: "*", schema: "public", table: "posts" }, () => loadPosts())
    .subscribe();
}

async function publish() {
  const content = $("postText")?.value.trim() || "";
  if (!content && !selectedFile) return toast("Escribe algo o selecciona una foto o video.");
  if (selectedFile && selectedFile.size > 50 * 1024 * 1024) return toast("El archivo supera el límite de 50 MB.");

  const button = $("publishBtn");
  button.disabled = true;
  button.textContent = "Publicando...";

  try {
    let media_path = null;
    let media_type = null;

    if (selectedFile) {
      const ext = selectedFile.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "");
      media_path = `${currentUser.id}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("conecta-media")
        .upload(media_path, selectedFile, { contentType: selectedFile.type, upsert: false });
      if (uploadError) throw uploadError;
      media_type = selectedFile.type.startsWith("video/") ? "video" : "image";
    }

    const { error } = await supabase.from("posts").insert({
      user_id: currentUser.id,
      content,
      media_path,
      media_type,
      visibility: $("postVisibility")?.value || "public"
    });
    if (error) throw error;

    $("postText").value = "";
    $("mediaInput").value = "";
    $("fileName").textContent = "";
    selectedFile = null;
    toast("¡Tu publicación ya aparece en el inicio de CONECTA!");
    await loadPosts();
  } catch (error) {
    toast(error.message || "No se pudo publicar. Revisa la conexión con Supabase.");
  } finally {
    button.disabled = false;
    button.textContent = "Publicar";
  }
}

async function loadPosts() {
  const list = $("postsList");
  if (!list || !currentUser) return;

  const { data: posts, error } = await supabase
    .from("posts")
    .select("id,user_id,content,media_path,media_type,created_at,profiles(display_name)")
    .order("created_at", { ascending: false })
    .limit(40);

  if (error) {
    list.innerHTML = "";
    const message = document.createElement("div");
    message.className = "card loading";
    message.textContent = `No se pudieron cargar las publicaciones: ${error.message}`;
    list.appendChild(message);
    return;
  }

  if (!posts?.length) {
    list.innerHTML = '<div class="card loading">Todavía no hay publicaciones. ¡Sé la primera persona en compartir algo!</div>';
    return;
  }

  const ids = posts.map(post => post.id);
  const { data: likes, error: likesError } = await supabase
    .from("post_likes")
    .select("post_id,user_id")
    .in("post_id", ids);
  if (likesError) console.warn("No se pudieron cargar los Me gusta:", likesError.message);

  const likeMap = new Map();
  (likes || []).forEach(like => {
    const item = likeMap.get(like.post_id) || { count: 0, mine: false };
    item.count++;
    if (like.user_id === currentUser.id) item.mine = true;
    likeMap.set(like.post_id, item);
  });

  list.innerHTML = "";
  for (const post of posts) {
    const author = post.profiles?.display_name || "Usuario CONECTA";
    const card = document.createElement("article");
    card.className = "card post-card";

    const head = document.createElement("div");
    head.className = "post-head";
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = initials(author);
    const meta = document.createElement("div");
    const authorName = document.createElement("span");
    authorName.className = "post-author";
    authorName.textContent = author;
    const date = document.createElement("small");
    date.className = "post-date";
    date.textContent = new Date(post.created_at).toLocaleString("es-SV");
    meta.append(authorName, date);
    head.append(avatar, meta);
    card.append(head);

    if (post.content) {
      const body = document.createElement("p");
      body.className = "post-text";
      body.textContent = post.content;
      card.append(body);
    }

    if (post.media_path) {
      const { data: signed, error: mediaError } = await supabase.storage
        .from("conecta-media")
        .createSignedUrl(post.media_path, 3600);
      if (signed?.signedUrl) {
        const media = post.media_type === "video" ? document.createElement("video") : document.createElement("img");
        media.className = "post-media";
        media.src = signed.signedUrl;
        if (media.tagName === "VIDEO") {
          media.controls = true;
          media.playsInline = true;
        } else {
          media.alt = "Imagen compartida";
        }
        card.append(media);
      } else if (mediaError) {
        console.warn("No se pudo abrir el archivo de la publicación:", mediaError.message);
      }
    }

    const info = likeMap.get(post.id) || { count: 0, mine: false };
    const actions = document.createElement("div");
    actions.className = "post-actions";
    const likeButton = document.createElement("button");
    likeButton.className = "post-action" + (info.mine ? " liked" : "");
    likeButton.textContent = `♥ Me gusta (${info.count})`;
    likeButton.addEventListener("click", () => toggleLike(post.id, info.mine));
    const commentButton = document.createElement("button");
    commentButton.className = "post-action";
    commentButton.textContent = "▢ Comentar";
    commentButton.addEventListener("click", () => toast("Los comentarios todavía no están activados en la base de datos."));
    actions.append(likeButton, commentButton);

    if (post.user_id === currentUser.id) {
      const deleteButton = document.createElement("button");
      deleteButton.className = "post-action";
      deleteButton.textContent = "Eliminar";
      deleteButton.addEventListener("click", async () => {
        if (!confirm("¿Quieres eliminar esta publicación?")) return;
        const { error: deleteError } = await supabase.from("posts").delete().eq("id", post.id);
        if (deleteError) toast(deleteError.message);
        else {
          toast("Publicación eliminada.");
          await loadPosts();
        }
      });
      actions.append(deleteButton);
    }

    card.append(actions);
    list.append(card);
  }
}

async function toggleLike(postId, liked) {
  const result = liked
    ? await supabase.from("post_likes").delete().eq("post_id", postId).eq("user_id", currentUser.id)
    : await supabase.from("post_likes").insert({ post_id: postId, user_id: currentUser.id });
  if (result.error) toast(result.error.message);
  else await loadPosts();
}

start();
