
const muro = document.getElementById("muroPublicaciones");
const texto = document.getElementById("textoPublicacion");
const archivo = document.getElementById("archivoPublicacion");
const preview = document.getElementById("vistaPrevia");
const btnPublicar = document.getElementById("btnPublicar");

let publicaciones = JSON.parse(
    localStorage.getItem("conecta_publicaciones") || "[]"
);

let archivoSeleccionado = null;

const usuario = {
    nombre: "Mi perfil",
    foto: document.getElementById("miFoto").src
};

archivo.addEventListener("change", () => {
    const file = archivo.files[0];

    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
        alert("El archivo no debe superar los 10 MB.");
        archivo.value = "";
        return;
    }

    archivoSeleccionado = file;

    const url = URL.createObjectURL(file);

    preview.innerHTML = "";

    const elemento = document.createElement(
        file.type.startsWith("video/") ? "video" : "img"
    );

    elemento.src = url;

    if (elemento.tagName === "VIDEO") {
        elemento.controls = true;
    }

    preview.appendChild(elemento);
});

btnPublicar.addEventListener("click", () => {

    const contenido = texto.value.trim();

    if (!contenido && !archivoSeleccionado) {
        alert("Escribe algo o selecciona una fotografía.");
        return;
    }

    const guardarPublicacion = (media = "") => {

        const publicacion = {
            id: Date.now(),
            usuario: usuario.nombre,
            foto: usuario.foto,
            texto: contenido,
            media,
            tipo: archivoSeleccionado?.type || "",
            fecha: new Date().toISOString(),
            likes: [],
            comentarios: []
        };

        publicaciones.unshift(publicacion);
        guardar();
        renderizar();

        texto.value = "";
        archivo.value = "";
        preview.innerHTML = "";
        archivoSeleccionado = null;
    };

    if (archivoSeleccionado) {
        const reader = new FileReader();

        reader.onload = () => guardarPublicacion(reader.result);
        reader.readAsDataURL(archivoSeleccionado);

    } else {
        guardarPublicacion();
    }
});

function guardar() {
    try {
        localStorage.setItem(
            "conecta_publicaciones",
            JSON.stringify(publicaciones)
        );
    } catch (error) {
        alert("No hay espacio suficiente para guardar la publicación. Para fotos y videos utiliza almacenamiento en servidor.");
    }
}

function renderizar() {

    muro.innerHTML = "";

    publicaciones.forEach(pub => {

        const card = document.createElement("article");
        card.className = "publicacion";

        const fecha = new Date(pub.fecha).toLocaleString("es-SV");

        const cabecera = document.createElement("div");
        cabecera.className = "pub-usuario";

        const foto = document.createElement("img");
        foto.src = pub.foto;
        foto.alt = "Foto de perfil";

        const datos = document.createElement("div");

        const nombre = document.createElement("strong");
        nombre.textContent = pub.usuario;

        const fechaElemento = document.createElement("div");
        fechaElemento.className = "pub-fecha";
        fechaElemento.textContent = fecha;

        datos.append(nombre, fechaElemento);
        cabecera.append(foto, datos);

        card.appendChild(cabecera);

        if (pub.id) {
            const eliminar = document.createElement("button");
            eliminar.className = "pub-eliminar";
            eliminar.textContent = "Eliminar";
            eliminar.addEventListener("click", () => {
                if (confirm("¿Eliminar esta publicación?")) {
                    publicaciones = publicaciones.filter(p => p.id !== pub.id);
                    guardar();
                    renderizar();
                }
            });
            card.appendChild(eliminar);
        }

        if (pub.texto) {
            const contenido = document.createElement("p");
            contenido.className = "pub-texto";
            contenido.textContent = pub.texto;
            card.appendChild(contenido);
        }

        if (pub.media) {
            const media = document.createElement(
                pub.tipo.startsWith("video/") ? "video" : "img"
            );

            media.src = pub.media;
            media.className = "pub-media";

            if (media.tagName === "VIDEO") {
                media.controls = true;
            }

            card.appendChild(media);
        }

        const estadisticas = document.createElement("div");
        estadisticas.className = "pub-estadisticas";
        estadisticas.textContent =
            `${pub.likes.length} Me gusta · ${pub.comentarios.length} comentarios`;

        card.appendChild(estadisticas);

        const acciones = document.createElement("div");
        acciones.className = "pub-acciones";

        const like = document.createElement("button");
        like.textContent = pub.likes.includes("usuario_actual")
            ? "❤️ Te gusta"
            : "👍 Me gusta";

        if (pub.likes.includes("usuario_actual")) {
            like.classList.add("activo");
        }

        like.addEventListener("click", () => {
            if (pub.likes.includes("usuario_actual")) {
                pub.likes = pub.likes.filter(x => x !== "usuario_actual");
            } else {
                pub.likes.push("usuario_actual");
            }
            guardar();
            renderizar();
        });

        const compartir = document.createElement("button");
        compartir.textContent = "↗ Compartir";

        compartir.addEventListener("click", async () => {
            const mensaje = `${pub.usuario}: ${pub.texto}`;

            if (navigator.share) {
                try {
                    await navigator.share({ title: "CONECTA", text: mensaje });
                } catch (e) {}
            } else {
                await navigator.clipboard.writeText(mensaje);
                alert("Texto copiado para compartir.");
            }
        });

        acciones.append(like, compartir);
        card.appendChild(acciones);

        const comentarios = document.createElement("div");
        comentarios.className = "pub-comentarios";

        const input = document.createElement("input");
        input.placeholder = "Escribe un comentario...";

        input.addEventListener("keydown", e => {
            if (e.key === "Enter" && input.value.trim()) {
                pub.comentarios.push({
                    usuario: "Mi perfil",
                    texto: input.value.trim()
                });

                guardar();
                renderizar();
            }
        });

        comentarios.appendChild(input);

        pub.comentarios.forEach(c => {
            const item = document.createElement("div");
            item.className = "comentario";
            item.textContent = `${c.usuario}: ${c.texto}`;
            comentarios.appendChild(item);
        });

        card.appendChild(comentarios);
        muro.appendChild(card);
    });
}

renderizar();
