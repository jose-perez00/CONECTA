import pathlib

p = pathlib.Path("test-regex.js")
t = p.read_text(encoding="utf-8")

# Extrae el bloque INV/REV y lo reinserta justo después del primer require.
start = t.find("const INV")
end_marker = t.find("REV[ch] = Number(b);")
end = t.find("}", end_marker) + 1
block = t[start:end]
t = t.replace(block, "", 1)
anchor = 'const fs = require("fs");'
t = t.replace(anchor, anchor + "\n" + block, 1)
p.write_text(t, encoding="utf-8")
print("movido OK")
