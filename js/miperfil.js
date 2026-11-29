
import { supabase, isConfigured } from "./config.js";

const $ = id => document.getElementById(id);

let usuario = null;
let perfil = null;

const BUCKET = "conecta-media";

function escaparPerfil(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#039;"
    })[c]);
}

function avisoPerfil(mensaje) {
    const elemento = $("perfilMensaje");
    elemento.textContent = mensaje;
    elemento.style.display = "block";

    setTimeout(() => elemento.style.display = "none", 3000);
}

async function urlFirmada(path) {
    if (!path) return "";

    const { data, error } = await supabase
        .storage
        .from(BUCKET)
        .createSignedUrl(path, 3600);

    return error ? "" : data.signedUrl;
}

function edadDe(birthYear) {
    if (!birthYear) return null;
    const edad = new Date().getFullYear() - Number(birthYear);
    return edad >= 10 && edad <= 120 ? edad : null;
}

async function mostrarPerfil(datos) {
    $("nombreUsuario").textContent = datos.display_name || "Mi nombre";
    $("ubicacionUsuario").textContent = "📍 " + (datos.city || "Mi ciudad");
    $("biografiaUsuario").textContent = datos.bio || "Cuéntales a los demás sobre ti.";

    const edad = edadDe(datos.birth_year);
    $("edadUsuario").textContent = edad ? edad + " años" : "No indicada";
    $("ciudadUsuario").textContent = datos.city || "No indicada";
    $("estadoSentimental").textContent = datos.relationship_status || "No indicado";

    const buscando = {
        amistad: "Amistad",
        noviazgo: "Noviazgo",
        seria: "Relación seria"
    };

    $("buscoUsuario").textContent =
        buscando[datos.seeking] || "No indicado";

    const foto = await urlFirmada(datos.avatar_path);
    $("fotoPerfil").src =
        foto || "https://placehold.co/200x200?text=Perfil";

    const portada = await urlFirmada(datos.cover_path);
    $("fotoPortada").src =
        portada || "https://placehold.co/1200x350?text=Mi+portada";

    const intereses = Array.isArray(datos.interests)
        ? datos.interests : [];

    $("interesesUsuario").innerHTML = intereses.length
        ? intereses.map(i => `<span>${escaparPerfil(i)}</span>`).join("")
        : "<span>Agrega tus intereses</span>";
}

function llenarFormulario(datos) {
    $("campoNombre").value = datos.display_name || "";
    const edad = edadDe(datos.birth_year);
    $("campoEdad").value = edad || "";
    $("campoCiudad").value = datos.city || "";
    $("campoBio").value = datos.bio || "";
    $("campoEstado").value = datos.relationship_status || "";
    $("campoBusco").value = datos.seeking || "";

    $("campoIntereses").value =
        Array.isArray(datos.interests)
            ? datos.interests.join(", ")
            : "";
}

async function cargarMiPerfil() {
    if (!isConfigured) {
        avisoPerfil("Configura Supabase en js/config.js para ver tu perfil.");
        return;
    }

    const { data: sesion, error: errorSesion } =
        await supabase.auth.getUser();

    if (errorSesion || !sesion.user) {
        location.href = "login.html";
        return;
    }

    usuario = sesion.user;

    const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", usuario.id)
        .maybeSingle();

    if (error) {
        console.error(error);
        avisoPerfil("No se pudo cargar tu perfil.");
        return;
    }

    perfil = data || {
        id: usuario.id,
        display_name: usuario.user_metadata?.display_name || ""
    };

    await mostrarPerfil(perfil);
    llenarFormulario(perfil);

    await cargarGaleria();
}

// Abrir y cerrar edición

$("btnEditar").addEventListener("click", () => {
    llenarFormulario(perfil);
    $("modalEditar").classList.add("abierto");
});

$("cerrarModal").addEventListener("click", () => {
    $("modalEditar").classList.remove("abierto");
});

// Guardar datos

$("formPerfil").addEventListener("submit", async e => {
    e.preventDefault();

    const intereses = $("campoIntereses").value
        .split(",")
        .map(x => x.trim())
        .filter(Boolean)
        .slice(0, 20);

    const edadTexto = $("campoEdad").value;
    const edad = edadTexto ? Number(edadTexto) : null;

    if (edad !== null && (!Number.isInteger(edad) || edad < 18 || edad > 120)) {
        avisoPerfil("La edad debe estar entre 18 y 120 años.");
        return;
    }

    const cambios = {
        display_name: $("campoNombre").value.trim(),
        birth_year: edad ? new Date().getFullYear() - edad : null,
        city: $("campoCiudad").value.trim(),
        bio: $("campoBio").value.trim(),
        relationship_status: $("campoEstado").value || null,
        seeking: $("campoBusco").value || null,
        interests: intereses,
        updated_at: new Date().toISOString()
    };

    const boton = e.submitter;
    boton.disabled = true;
    boton.textContent = "Guardando...";

    const { data, error } = await supabase
        .from("profiles")
        .update(cambios)
        .eq("id", usuario.id)
        .select()
        .single();

    boton.disabled = false;
    boton.textContent = "Guardar cambios";

    if (error) {
        console.error(error);
        avisoPerfil("Error al guardar. Revisa la tabla profiles.");
        return;
    }

    perfil = { ...perfil, ...data };

    await mostrarPerfil(perfil);
    $("modalEditar").classList.remove("abierto");

    avisoPerfil("¡Tu perfil se actualizó correctamente!");
});

// Subir imágenes a Supabase Storage

async function subirImagen(archivo, tipo) {
    if (!archivo || !usuario) return;

    if (!archivo.type.startsWith("image/")) {
        avisoPerfil("Selecciona una imagen válida.");
        return;
    }

    if (archivo.size > 5 * 1024 * 1024) {
        avisoPerfil("La imagen no debe superar 5 MB.");
        return;
    }

    const extension = archivo.name.split(".").pop().toLowerCase();

    if (!["jpg", "jpeg", "png", "webp"].includes(extension)) {
        avisoPerfil("Formato no permitido.");
        return;
    }

    avisoPerfil("Subiendo fotografía...");

    const ruta = `${usuario.id}/${tipo}-${crypto.randomUUID()}.${extension}`;

    const { error: errorSubida } = await supabase.storage
        .from(BUCKET)
        .upload(ruta, archivo, {
            upsert: false,
            contentType: archivo.type
        });

    if (errorSubida) {
        console.error(errorSubida);
        avisoPerfil("No se pudo subir la imagen.");
        return;
    }

    const columna = tipo === "avatar" ? "avatar_path" : "cover_path";

    const { data, error } = await supabase
        .from("profiles")
        .update({ [columna]: ruta })
        .eq("id", usuario.id)
        .select()
        .single();

    if (error) {
        console.error(error);
        avisoPerfil("La imagen se subió, pero no se pudo guardar en el perfil.");
        return;
    }

    perfil = { ...perfil, ...data };
    await mostrarPerfil(perfil);

    avisoPerfil("¡Fotografía actualizada!");
}

$("archivoPerfil").addEventListener("change", e => {
    subirImagen(e.target.files[0], "avatar");
    e.target.value = "";
});

$("archivoPortada").addEventListener("change", e => {
    subirImagen(e.target.files[0], "cover");
    e.target.value = "";
});

// Galería de fotografías

async function cargarGaleria() {
    const { data, error } = await supabase
        .from("profile_photos")
        .select("id, photo_path")
        .eq("user_id", usuario.id)
        .order("created_at", { ascending: false });

    if (error) {
        console.error(error);
        $("galeriaFotos").innerHTML =
            '<p class="galeria-vacia">No se pudo cargar la galería.</p>';
        return;
    }

    if (!data.length) {
        $("galeriaFotos").innerHTML =
            '<p class="galeria-vacia">Todavía no has agregado fotografías.</p>';
        return;
    }

    $("galeriaFotos").innerHTML = "";

    for (const foto of data) {
        const url = await urlFirmada(foto.photo_path);

        if (!url) continue;

        const img = document.createElement("img");
        img.src = url;
        img.alt = "Fotografía de mi perfil";
        $("galeriaFotos").append(img);
    }
}

$("archivoGaleria").addEventListener("change", async e => {
    const archivos = Array.from(e.target.files || []);

    if (!archivos.length) return;

    if (archivos.length > 10) {
        avisoPerfil("Puedes seleccionar hasta 10 fotografías por vez.");
        e.target.value = "";
        return;
    }

    let exitosas = 0;

    for (const archivo of archivos) {
        if (!archivo.type.startsWith("image/") ||
            archivo.size > 5 * 1024 * 1024) {
            continue;
        }

        const extension = archivo.name.split(".").pop().toLowerCase();

        if (!["jpg", "jpeg", "png", "webp"].includes(extension)) {
            continue;
        }

        const ruta = `${usuario.id}/gallery-${crypto.randomUUID()}.${extension}`;

        const { error } = await supabase.storage
            .from(BUCKET)
            .upload(ruta, archivo, {
                contentType: archivo.type
            });

        if (error) {
            console.error(error);
            continue;
        }

        const { error: errorRegistro } = await supabase
            .from("profile_photos")
            .insert({
                user_id: usuario.id,
                photo_path: ruta
            });

        if (errorRegistro) {
            console.error(errorRegistro);
            continue;
        }

        exitosas++;
    }

    e.target.value = "";

    await cargarGaleria();

    avisoPerfil(
        exitosas
            ? `${exitosas} fotografía(s) agregadas.`
            : "No se pudieron agregar las fotografías."
    );
});

cargarMiPerfil();
