
import { supabase, isConfigured } from "./config.js";

const $ = id => document.getElementById(id);

let me = null;
let toastTimer;

function notify(message) {
  const box = $("friendsToast");
  box.textContent = message;
  box.classList.add("show");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.classList.remove("show");
  }, 3000);
}

function initials(name = "?") {
  return name.trim().slice(0, 1).toUpperCase() || "?";
}

function setEmpty(id, message) {
  $(id).textContent = message;
  $(id).className = "friends-empty";
}

function switchTab(tab) {
  document.querySelectorAll(".friends-tab").forEach(button => {
    button.classList.toggle("active", button.dataset.tab === tab);
  });

  document.querySelectorAll(".friends-panel").forEach(panel => {
    panel.classList.toggle("active", panel.id === `panel-${tab}`);
  });

  if (tab === "received") loadReceived();
  if (tab === "sent") loadSent();
  if (tab === "list") loadFriends();
}

function actionButton(label, className, handler) {
  const button = document.createElement("button");

  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", handler);

  return button;
}

async function getProfiles(ids) {
  if (!ids.length) return [];

  const { data, error } = await supabase
    .from("profiles")
    .select("id,display_name,city,bio,avatar_path")
    .in("id", ids);

  if (error) throw error;

  return data || [];
}

async function getAvatar(path) {
  if (!path) return "";

  const { data, error } = await supabase
    .storage
    .from("conecta-media")
    .createSignedUrl(path, 1800);

  return error ? "" : data.signedUrl;
}

function personCard(profile, actions, avatar = "") {
  const card = document.createElement("article");
  card.className = "person-card";

  const top = document.createElement("div");
  top.className = "person-top";

  const photo = document.createElement("div");
  photo.className = "person-avatar";

  if (avatar) {
    const img = document.createElement("img");
    img.src = avatar;
    img.alt = "Foto de perfil";
    photo.append(img);
  } else {
    photo.textContent = initials(profile.display_name);
  }

  const info = document.createElement("div");
  info.className = "person-info";

  const name = document.createElement("div");
  name.className = "person-name";
  name.textContent = profile.display_name || "Usuario";

  const city = document.createElement("div");
  city.className = "person-city";
  city.textContent = profile.city || "Ciudad no indicada";

  info.append(name, city);
  top.append(photo, info);

  const bio = document.createElement("p");
  bio.className = "person-bio";
  bio.textContent = profile.bio || "Todavía no ha agregado una descripción.";

  const actionBox = document.createElement("div");
  actionBox.className = "person-actions";
  actionBox.append(...actions);

  card.append(top, bio, actionBox);

  return card;
}

// CONTADORES
async function loadCounts() {
  const { count: friendsCount } = await supabase
    .from("friend_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "accepted")
    .or(`requester_id.eq.${me.id},receiver_id.eq.${me.id}`);

  $("friendsTotal").textContent = friendsCount || 0;

  const { count: receivedCount } = await supabase
    .from("friend_requests")
    .select("id", { count: "exact", head: true })
    .eq("receiver_id", me.id)
    .eq("status", "pending");

  $("receivedCount").textContent = receivedCount || 0;
}

// BUSCAR PERSONAS
async function loadDiscover() {
  const term = $("peopleSearch").value.trim();

  if (term.length < 2) {
    return setEmpty(
      "discoverList",
      "Escribe al menos 2 caracteres para buscar personas."
    );
  }

  setEmpty("discoverList", "Buscando personas...");

  try {
    const safe = term.replace(/[,%()]/g, " ").trim();

    const { data: profiles, error } = await supabase
      .from("profiles")
      .select("id,display_name,city,bio,avatar_path")
      .or(`display_name.ilike.%${safe}%,city.ilike.%${safe}%`)
      .neq("id", me.id)
      .limit(30);

    if (error) throw error;

    if (!profiles.length) {
      return setEmpty(
        "discoverList",
        "No encontramos personas con esa búsqueda."
      );
    }

    const { data: related, error: relError } = await supabase
      .from("friend_requests")
      .select("id,requester_id,receiver_id,status")
      .or(`requester_id.eq.${me.id},receiver_id.eq.${me.id}`);

    if (relError) throw relError;

    const relations = new Map();

    (related || []).forEach(r => {
      const other = r.requester_id === me.id
        ? r.receiver_id
        : r.requester_id;

      relations.set(other, r);
    });

    const container = $("discoverList");
    container.innerHTML = "";

    for (const profile of profiles) {
      const relation = relations.get(profile.id);
      const avatar = await getAvatar(profile.avatar_path);

      let actions = [];

      if (!relation || relation.status === "rejected") {
        const message = document.createElement("textarea");

        message.className = "friend-message";
        message.rows = 1;
        message.maxLength = 180;
        message.placeholder = "Mensaje de presentación (opcional)";

        const send = actionButton(
          "＋ Agregar amigo",
          "friend-primary",
          () => sendRequest(profile.id, message.value.trim())
        );

        const card = personCard(profile, [send], avatar);

        card.querySelector(".person-actions").before(message);
        container.append(card);
        continue;
      }

      if (relation.status === "accepted") {
        actions.push(actionButton(
          "✓ Ya son amigos",
          "friend-secondary",
          () => switchTab("list")
        ));
      } else if (relation.requester_id === me.id) {
        actions.push(actionButton(
          "Solicitud enviada",
          "friend-secondary",
          () => switchTab("sent")
        ));
      } else {
        actions.push(actionButton(
          "Ver solicitud",
          "friend-primary",
          () => switchTab("received")
        ));
      }

      container.append(personCard(profile, actions, avatar));
    }

  } catch (error) {
    setEmpty("discoverList", "Error: " + error.message);
  }
}

// ENVIAR SOLICITUD
async function sendRequest(receiverId, message) {
  try {
    const { error } = await supabase
      .from("friend_requests")
      .insert({
        requester_id: me.id,
        receiver_id: receiverId,
        message: message || null,
        status: "pending"
      });

    if (error) {
      if (error.code === "23505") {
        throw new Error("Ya existe una solicitud o amistad.");
      }
      throw error;
    }

    notify("Solicitud de amistad enviada.");

    await loadDiscover();
    await loadCounts();

  } catch (error) {
    notify(error.message);
  }
}

// SOLICITUDES RECIBIDAS
async function loadReceived() {
  setEmpty("receivedList", "Cargando solicitudes...");

  try {
    const { data, error } = await supabase
      .from("friend_requests")
      .select("id,requester_id,message,created_at")
      .eq("receiver_id", me.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) throw error;

    if (!data.length) {
      return setEmpty(
        "receivedList",
        "No tienes solicitudes pendientes."
      );
    }

    const profiles = await getProfiles(
      data.map(r => r.requester_id)
    );

    const map = new Map(profiles.map(p => [p.id, p]));
    const container = $("receivedList");

    container.innerHTML = "";

    for (const request of data) {
      const profile = map.get(request.requester_id);
      if (!profile) continue;

      const accept = actionButton(
        "✓ Aceptar",
        "friend-primary",
        () => respondRequest(request.id, "accepted")
      );

      const reject = actionButton(
        "Rechazar",
        "friend-danger",
        () => respondRequest(request.id, "rejected")
      );

      const avatar = await getAvatar(profile.avatar_path);
      const card = personCard(profile, [accept, reject], avatar);

      if (request.message) {
        const note = document.createElement("p");
        note.className = "person-bio";
        note.textContent = "Mensaje: " + request.message;
        card.querySelector(".person-top").after(note);
      }

      container.append(card);
    }

  } catch (error) {
    setEmpty("receivedList", "Error: " + error.message);
  }
}

// ACEPTAR O RECHAZAR
async function respondRequest(id, status) {
  const { error } = await supabase
    .from("friend_requests")
    .update({ status })
    .eq("id", id)
    .eq("receiver_id", me.id)
    .eq("status", "pending");

  if (error) {
    return notify(error.message);
  }

  notify(
    status === "accepted"
      ? "¡Ahora son amigos!"
      : "Solicitud rechazada."
  );

  await loadReceived();
  await loadCounts();
}

// SOLICITUDES ENVIADAS
async function loadSent() {
  setEmpty("sentList", "Cargando solicitudes...");

  try {
    const { data, error } = await supabase
      .from("friend_requests")
      .select("id,receiver_id,created_at")
      .eq("requester_id", me.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) throw error;

    if (!data.length) {
      return setEmpty("sentList", "No tienes solicitudes pendientes.");
    }

    const profiles = await getProfiles(
      data.map(r => r.receiver_id)
    );

    const map = new Map(profiles.map(p => [p.id, p]));
    const container = $("sentList");

    container.innerHTML = "";

    for (const request of data) {
      const profile = map.get(request.receiver_id);
      if (!profile) continue;

      const cancel = actionButton(
        "Cancelar solicitud",
        "friend-secondary",
        async () => {
          const { error } = await supabase
            .from("friend_requests")
            .delete()
            .eq("id", request.id)
            .eq("requester_id", me.id);

          if (error) {
            notify(error.message);
          } else {
            notify("Solicitud cancelada.");
            loadSent();
            loadCounts();
          }
        }
      );

      container.append(
        personCard(
          profile,
          [cancel],
          await getAvatar(profile.avatar_path)
        )
      );
    }

  } catch (error) {
    setEmpty("sentList", "Error: " + error.message);
  }
}

// MIS AMIGOS
async function loadFriends() {
  setEmpty("myFriendsList", "Cargando amigos...");

  try {
    const { data, error } = await supabase
      .from("friend_requests")
      .select("id,requester_id,receiver_id")
      .eq("status", "accepted")
      .or(`requester_id.eq.${me.id},receiver_id.eq.${me.id}`);

    if (error) throw error;

    if (!data.length) {
      return setEmpty(
        "myFriendsList",
        "Todavía no tienes amigos. ¡Busca personas!"
      );
    }

    const ids = data.map(r =>
      r.requester_id === me.id
        ? r.receiver_id
        : r.requester_id
    );

    const profiles = await getProfiles(ids);
    const requestMap = new Map(
      data.map(r => [
        r.requester_id === me.id
          ? r.receiver_id
          : r.requester_id,
        r.id
      ])
    );

    const container = $("myFriendsList");
    container.innerHTML = "";

    for (const profile of profiles) {
      const remove = actionButton(
        "Eliminar amistad",
        "friend-danger",
        async () => {
          if (!confirm(
            `¿Quieres eliminar a ${profile.display_name} de tus amigos?`
          )) return;

          const { error } = await supabase
            .from("friend_requests")
            .delete()
            .eq("id", requestMap.get(profile.id));

          if (error) {
            notify(error.message);
          } else {
            notify("Amistad eliminada.");
            loadFriends();
            loadCounts();
          }
        }
      );

      const message = actionButton(
        "Enviar mensaje",
        "friend-secondary",
        () => location.href = `mensajes.html?user=${profile.id}`
      );

      container.append(
        personCard(
          profile,
          [remove, message],
          await getAvatar(profile.avatar_path)
        )
      );
    }

  } catch (error) {
    setEmpty("myFriendsList", "Error: " + error.message);
  }
}

// INICIAR APLICACIÓN
async function init() {
  if (!isConfigured) {
    ["discoverList", "receivedList", "sentList", "myFriendsList"]
      .forEach(id => setEmpty(
        id,
        "Configura Supabase en js/config.js antes de usar Amigos."
      ));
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

  document.querySelectorAll(".friends-tab").forEach(button => {
    button.addEventListener("click", () => {
      switchTab(button.dataset.tab);
    });
  });

  $("searchPeopleBtn").addEventListener("click", loadDiscover);

  $("peopleSearch").addEventListener("keydown", event => {
    if (event.key === "Enter") loadDiscover();
  });

  $("globalSearch").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      $("peopleSearch").value = event.target.value;
      switchTab("discover");
      loadDiscover();
    }
  });

  await loadCounts();

  supabase.channel("friend-requests-live")
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "friend_requests"
      },
      async () => {
        await loadCounts();

        const active = document.querySelector(
          ".friends-tab.active"
        )?.dataset.tab;

        if (active === "received") loadReceived();
        if (active === "sent") loadSent();
        if (active === "list") loadFriends();
      }
    )
    .subscribe();
}

init();
