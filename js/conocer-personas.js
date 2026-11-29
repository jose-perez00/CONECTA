
import { supabase, isConfigured } from "./config.js";

const cp = document.getElementById("cpPersonas");

let cpUsuario = null;
let cpDatos = [];
let cpIntereses = [];
let cpCategoria = "todos";

function cpAviso(texto) {
    const mensaje = document.getElementById("cpMensaje");
    mensaje.textContent = texto;
    mensaje.style.display = "block";

    setTimeout(() => mensaje.style.display = "none", 3000);
}

function cpEscapar(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#039;"
    })[c]);
}

async function cpFoto(path) {
    if (!path) return "";

    const { data, error } = await supabase
        .storage
        .from("conecta-media")
        .createSignedUrl(path, 1800);

    return error ? "" : data.signedUrl;
}

async function cpIniciar() {
    if (!isConfigured) {
        cp.innerHTML = '<p class="cp-vacio">Configura Supabase en <b>js/config.js</b> para conocer personas.</p>';
        return;
    }

    const { data: usuario, error } = await supabase.auth.getUser();

    if (error || !usuario.user) {
        location.href = "login.html";
        return;
    }

    cpUsuario = usuario.user;

    await cpCargar();
}

async function cpCargar() {
    cp.innerHTML = '<p class="cp-cargando">Buscando personas...</p>';

    const { data, error } = await supabase
        .from("profiles")
        .select("id, display_name, city, bio, avatar_path, seeking, birth_year")
        .neq("id", cpUsuario.id)
        .limit(100);

    if (error) {
        console.error(error);
        cp.innerHTML = '<p class="cp-vacio">No se pudieron cargar los perfiles. Revisa que ejecutaste el SQL de supabase/schema.sql.</p>';
        return;
    }

    cpDatos = data || [];

    const { data: intereses, error: errorIntereses } = await supabase
        .from("profile_interests")
        .select("sender_id, receiver_id, status")
        .eq("sender_id", cpUsuario.id);

    if (errorIntereses) console.error(errorIntereses);

    cpIntereses = intereses || [];

    await cpMostrar();
}

function cpEdadDe(birthYear) {
    if (!birthYear) return null;
    const edad = new Date().getFullYear() - Number(birthYear);
    return edad >= 10 && edad <= 110 ? edad : null;
}

async function cpMostrar() {
    const nombre = document.getElementById("cpBuscar").value.toLowerCase().trim();
    const ciudad = document.getElementById("cpCiudad").value.toLowerCase().trim();
    const edad = document.getElementById("cpEdad").value;

    const resultados = cpDatos.filter(p => {
        const nombrePersona = (p.display_name || "").toLowerCase();
        const ciudadPersona = (p.city || "").toLowerCase();
        const tipo = (p.seeking || "").toLowerCase();
        const edadPersona = cpEdadDe(p.birth_year);

        const coincideNombre = nombrePersona.includes(nombre);
        const coincideCiudad = ciudadPersona.includes(ciudad);
        const coincideTipo = cpCategoria === "todos" || tipo === cpCategoria;

        let coincideEdad = true;

        if (edad && edadPersona !== null) {
            const [min, max] = edad.split("-").map(Number);
            coincideEdad = edadPersona >= min && edadPersona <= max;
        }

        return coincideNombre && coincideCiudad && coincideTipo && coincideEdad;
    });

    document.getElementById("cpContador").textContent =
        `${resultados.length} personas`;

    if (!resultados.length) {
        cp.innerHTML = '<p class="cp-vacio">No encontramos personas con estos filtros.</p>';
        return;
    }

    const tarjetas = [];

    for (const p of resultados) {
        const nombrePersona = p.display_name || "Usuario";
        const foto = await cpFoto(p.avatar_path);
        const edadPersona = cpEdadDe(p.birth_year);
        const interes = cpIntereses.find(i => i.receiver_id === p.id);

        let botonTexto = "❤️ Me interesa";
        let desactivado = false;

        if (interes?.status === "pending") {
            botonTexto = "Interés enviado";
            desactivado = true;
        }
        if (interes?.status === "accepted") {
            botonTexto = "Conexión creada ❤️";
            desactivado = true;
        }

        const tipoTexto = {
            amistad: "🤝 Amistad",
            noviazgo: "💕 Noviazgo",
            seria: "❤️ Relación seria"
        }[p.seeking] || "🌎 Conocer personas";

        const tarjeta = document.createElement("article");
        tarjeta.className = "cp-card";

        tarjeta.innerHTML = `
            <div class="cp-foto-contenedor">
                ${foto
                    ? `<img class="cp-foto" src="${cpEscapar(foto)}" alt="Perfil de ${cpEscapar(nombrePersona)}">`
                    : `<div class="cp-foto cp-foto-inicial">${cpEscapar(nombrePersona.slice(0, 1).toUpperCase())}</div>`}
                <span class="cp-tipo">${tipoTexto}</span>
            </div>

            <div class="cp-info">
                <h3>${cpEscapar(nombrePersona)}${edadPersona ? ", " + edadPersona : ""}</h3>

                <p class="cp-ubicacion">
                    📍 ${cpEscapar(p.city || "Ubicación no indicada")}
                </p>

                <p class="cp-biografia">
                    ${cpEscapar(p.bio || "Una nueva persona por conocer.")}
                </p>

                <button class="cp-boton cp-me-gusta"
                        ${desactivado ? "disabled" : ""}>
                    ${botonTexto}
                </button>

                <a class="cp-boton cp-perfil"
                   style="display:block;text-align:center;text-decoration:none"
                   href="perfil.html?id=${encodeURIComponent(p.id)}">
                   Ver perfil
                </a>
            </div>
        `;

        const boton = tarjeta.querySelector(".cp-me-gusta");

        if (!desactivado) {
            boton.addEventListener("click", async () => {
                await cpEnviarInteres(p.id, boton);
            });
        }

        tarjetas.push(tarjeta);
    }

    cp.innerHTML = "";
    cp.append(...tarjetas);
}

async function cpEnviarInteres(personaId, boton) {
    if (!cpUsuario || personaId === cpUsuario.id) return;

    if (cpIntereses.some(i => i.receiver_id === personaId)) {
        cpAviso("Ya has enviado interés a esta persona.");
        return;
    }

    boton.disabled = true;
    boton.textContent = "Enviando...";

    const { data, error } = await supabase
        .from("profile_interests")
        .insert({
            sender_id: cpUsuario.id,
            receiver_id: personaId,
            status: "pending"
        })
        .select("sender_id, receiver_id, status")
        .single();

    if (error) {
        console.error(error);
        boton.disabled = false;
        boton.textContent = "❤️ Me interesa";
        cpAviso("No se pudo enviar el interés.");
        return;
    }

    cpIntereses.push(data);

    boton.textContent = "Interés enviado ❤️";
    cpAviso("¡Tu interés ha sido enviado!");
}

document.getElementById("cpFiltrar").addEventListener("click", cpMostrar);

document.getElementById("cpBuscar").addEventListener("input", cpMostrar);
document.getElementById("cpCiudad").addEventListener("input", cpMostrar);
document.getElementById("cpEdad").addEventListener("change", cpMostrar);

document.querySelectorAll(".cp-categoria").forEach(boton => {
    boton.addEventListener("click", () => {
        document.querySelector(".cp-categoria.activa")
            ?.classList.remove("activa");

        boton.classList.add("activa");
        cpCategoria = boton.dataset.tipo;
        cpMostrar();
    });
});

cpIniciar();
