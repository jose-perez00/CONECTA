// CONECTA: panel de administración.
// Requiere ser administrador (profiles.is_admin = true) y haber ejecutado
// supabase/seguridad.sql. Solo carga datos si la sesión es de admin.
import { supabase, isConfigured } from "./config.js";

const $ = id => document.getElementById(id);
const toast = message => {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
};

let me = null;

function setEmpty(id, html) {
  $(id).innerHTML = `<div class="card loading">${html}</div>`;
}

async function logAction(action, targetId = null, detail = {}) {
  await supabase.from("admin_log").insert({ admin_id: me.id, action, target_id: targetId, detail });
}

// ==================== USUARIOS ====================
async function loadUsers() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name, city, is_admin, profile_visibility, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) return setEmpty("usersList", "Error: " + error.message);

  const list = $("usersList");
  list.innerHTML = "";
  for (const user of data || []) {
    const row = document.createElement("article");
    row.className = "card admin-row";
    row.innerHTML = `
      <div>
        <strong>${user.display_name || "Usuario"}</strong>
        <small>${user.city || "Sin ciudad"} · ${new Date(user.created_at).toLocaleDateString("es-SV")}</small>
      </div>
      <div class="admin-row-badges">
        ${user.is_admin ? '<span class="badge admin">Admin</span>' : ''}
        <span class="badge">${user.profile_visibility}</span>
      </div>
    `;

    const actions = document.createElement("div");
    actions.className = "admin-actions";

    const toggleAdmin = document.createElement("button");
    toggleAdmin.className = "outline-btn small";
    toggleAdmin.textContent = user.is_admin ? "Quitar admin" : "Hacer admin";
    toggleAdmin.addEventListener("click", async () => {
      const { error: err } = await supabase.from("profiles")
        .update({ is_admin: !user.is_admin }).eq("id", user.id);
      if (err) return toast(err.message);
      await logAction(user.is_admin ? "quitar_admin" : "dar_admin", user.id);
      toast("Permisos actualizados.");
      loadUsers();
    });
    actions.append(toggleAdmin);

    // No puedes quitarte admin a ti mismo.
    if (user.id !== me.id) {
      const ban = document.createElement("button");
      ban.className = "outline-btn small danger";
      ban.textContent = "Suspender";
      ban.title = "Impide iniciar sesión (banned_until = +30 días)";
      ban.addEventListener("click", async () => {
        if (!confirm(`¿Suspender a ${user.display_name || "este usuario"} por 30 días?`)) return;
        const { data: authData, error: err } = await supabase.auth.admin.updateUserById(user.id, {
          banned_until: new Date(Date.now() + 30 * 864e5).toISOString()
        });
        // auth.admin requiere la service_role key, por lo que en el navegador
        // fallará; lo correcto es hacerlo con una Edge Function o desde el Dashboard.
        if (err) {
          toast("Para suspender cuentas usa el Dashboard (Auth > Users) o una Edge Function.");
          console.warn(err.message);
        } else {
          await logAction("suspender", user.id);
          toast("Usuario suspendido.");
        }
      });
      actions.append(ban);
    }

    row.append(actions);
    list.append(row);
  }
}

// ==================== PUBLICACIONES ====================
async function loadPostsAdmin() {
  const { data, error } = await supabase
    .from("posts")
    .select("id, user_id, content, media_path, media_type, visibility, created_at, profiles(display_name)")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return setEmpty("postsAdmin", "Error: " + error.message);

  const list = $("postsAdmin");
  list.innerHTML = "";
  for (const post of data || []) {
    const row = document.createElement("article");
    row.className = "card admin-row";
    row.innerHTML = `
      <div>
        <strong>${post.profiles?.display_name || "Usuario"}</strong>
        <small>${new Date(post.created_at).toLocaleString("es-SV")} · ${post.visibility}</small>
        <p class="admin-post-text">${(post.content || "(media)").slice(0, 160)}</p>
      </div>
    `;
    const actions = document.createElement("div");
    actions.className = "admin-actions";
    const del = document.createElement("button");
    del.className = "outline-btn small danger";
    del.textContent = "Eliminar";
    del.addEventListener("click", async () => {
      if (!confirm("¿Eliminar esta publicación?")) return;
      if (post.media_path) await supabase.storage.from("conecta-media").remove([post.media_path]);
      const { error: err } = await supabase.from("posts").delete().eq("id", post.id);
      if (err) return toast(err.message);
      await logAction("eliminar_publicacion", post.id, { owner: post.user_id });
      toast("Publicación eliminada.");
      loadPostsAdmin();
    });
    actions.append(del);
    row.append(actions);
    list.append(row);
  }
}

// ==================== REPORTES ====================
async function loadReports() {
  const { data, error } = await supabase
    .from("reports")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return setEmpty("reportsList", "Error: " + error.message);

  const list = $("reportsList");
  list.innerHTML = "";
  if (!data?.length) {
    list.innerHTML = '<div class="card loading">No hay reportes abiertos. 🎉</div>';
    return;
  }
  for (const report of data) {
    const row = document.createElement("article");
    row.className = "card admin-row";
    row.innerHTML = `
      <div>
        <strong>${report.reason}</strong>
        <small>${report.target_type} · ${new Date(report.created_at).toLocaleString("es-SV")} · ${report.status}</small>
        ${report.detail ? `<p class="admin-post-text">${report.detail.slice(0, 200)}</p>` : ''}
      </div>
    `;
    const actions = document.createElement("div");
    actions.className = "admin-actions";
    for (const [status, label] of [["reviewing","Revisar"],["resolved","Resuelto"],["dismissed","Descartar"]]) {
      const b = document.createElement("button");
      b.className = "outline-btn small";
      b.textContent = label;
      b.addEventListener("click", async () => {
        const { error: err } = await supabase.from("reports").update({ status }).eq("id", report.id);
        if (err) return toast(err.message);
        await logAction("reporte_" + status, report.id);
        loadReports();
      });
      actions.append(b);
    }
    row.append(actions);
    list.append(row);
  }
}

// ==================== BITÁCORA ====================
async function loadLog() {
  const { data, error } = await supabase
    .from("admin_log")
    .select("id, admin_id, action, created_at, profiles(display_name)")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return setEmpty("logList", "Error: " + error.message);

  const list = $("logList");
  list.innerHTML = "";
  if (!data?.length) {
    list.innerHTML = '<div class="card loading">Sin acciones registradas todavía.</div>';
    return;
  }
  for (const entry of data) {
    const row = document.createElement("div");
    row.className = "card admin-row";
    row.innerHTML = `
      <div>
        <strong>${entry.profiles?.display_name || "Admin"}</strong>
        <small>${entry.action} · ${new Date(entry.created_at).toLocaleString("es-SV")}</small>
      </div>
    `;
    list.append(row);
  }
}

// ==================== TABS ====================
function setupTabs() {
  document.querySelectorAll(".admin-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab").forEach(t => t.classList.remove("active"));
      document.querySelectorAll(".admin-panel").forEach(p => p.classList.add("hidden"));
      tab.classList.add("active");
      $(`tab-${tab.dataset.tab}`).classList.remove("hidden");
    });
  });
}

async function start() {
  if (!isConfigured) {
    ["usersList","postsAdmin","reportsList","logList"].forEach(id => {
      if ($(id)) setEmpty(id, "Configura Supabase en <b>js/config.js</b> y ejecuta <b>supabase/seguridad.sql</b>.");
    });
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { location.href = "login.html"; return; }
  me = session.user;

  $("logoutBtn")?.addEventListener("click", async () => {
    await supabase.auth.signOut();
    location.href = "login.html";
  });

  setupTabs();

  // Verifica que sea administrador.
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", me.id)
    .maybeSingle();

  if (!profile?.is_admin) {
    ["usersList","postsAdmin","reportsList","logList"].forEach(id => {
      if ($(id)) setEmpty(id, "⛔ No tienes permisos de administrador. Un admin debe darte acceso ejecutando:<br><code>update public.profiles set is_admin = true where id = '" + me.id + "';</code>");
    });
    return;
  }

  loadUsers();
  loadPostsAdmin();
  loadReports();
  loadLog();

  supabase
    .channel("conecta-admin")
    .on("postgres_changes", { event: "*", schema: "public", table: "reports" }, () => loadReports())
    .subscribe();
}

start();
