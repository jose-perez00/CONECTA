// Repara mojibake: el texto UTF-8 fue leído como Windows-1252 (latín) y re-guardado
// como UTF-8. Invertimos la conversión: tomamos los code points del texto roto como
// bytes y los decodificamos como UTF-8 real. Solo actúa si la decodificación es válida.
const fs = require("fs");

const files = [
  "index.html", "amigos.html", "mensajes.html", "perfil.html",
  "conocer-personas.html", "login.html", "registro.html",
  "publicaciones.html", "paginas/mensajes.html",
  "js/app.js", "js/amigos.js", "js/mensajes.js", "js/auth.js",
  "js/perfil.js", "js/miperfil.js", "js/conocer-personas.js",
  "js/publicaciones.js", "js/historias.js", "js/config.js",
  "css/estilos.css", "css/responsive.css", "css/mensajes.css",
  "css/amigo.css", "css/miperfil.css", "css/publicaciones.css",
  "css/conocer-personas.css", "LEEME.txt",
];

const HIGH = "\u0080-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018\u2019\u201A\u201C\u201D\u201E\u2020\u2021\u2026\u2030\u2039\u203A\u20AC";
const suspicious = new RegExp("[\\u00C2-\\u00C3\\u00E2][" + HIGH + "]+", "g");

function fixMatch(m) {
  // Cada code point del texto roto corresponde a un byte de la cadena UTF-8 original.
  const bytes = Uint8Array.from([...m].map(c => c.charCodeAt(0) & 0xFF));
  const decoded = Buffer.from(bytes).toString("utf8");
  if (decoded.includes("\uFFFD")) return m; // no es UTF-8 válido, se queda igual
  if ([...decoded].map(c => c.charCodeAt(0)).join(",") !== bytes.join(",")) {
    // Solo reemplazamos si la inversa es exacta (evita falsos positivos)
    const recheck = Buffer.from(decoded, "utf8");
    if (!recheck.equals(bytes)) return m;
  }
  return decoded;
}

for (const file of files) {
  if (!fs.existsSync(file)) { console.log("no existe:", file); continue; }
  const original = fs.readFileSync(file, "utf8");
  const fixed = original.replace(suspicious, fixMatch);
  if (fixed !== original) {
    fs.writeFileSync(file, fixed, "utf8");
    console.log("reparado:", file);
  } else {
    console.log("limpio:", file);
  }
}
