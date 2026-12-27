# Nuestros momentos

App web para colorear por número con S Pen, dedo o ratón. Se instala desde el navegador y funciona sin internet.
Incluye 9 láminas y una página libre.

- Pincel con presión del S Pen, relleno por zona y borrador (también con el botón del S Pen).
- «No salirse de la zona» y «Resaltar zonas del color», activables en el menú.
- Dos dedos para acercar y mover. Al detectar el S Pen, la mano deja de pintar.
- Lo pintado se guarda solo, en cada dispositivo. No se envía a ningún servidor.

## Probar en la computadora

    python3 -m http.server -d public 8000

## Publicar

Es un sitio estático en `public/`, sin compilación. `wrangler.jsonc` lo deja listo para Cloudflare Workers:
en el panel, Workers & Pages → Create → importar este repositorio → Deploy. El repositorio puede ser privado;
la app publicada la puede abrir cualquiera que tenga el link.

Al publicar cambios, aumenta `VERSION` en `public/sw.js` para que las apps instaladas se actualicen.

## Regenerar las láminas

    python3 tools/extraer.py cuadernillo.pdf

Tipografía: Poppins (SIL OFL, `public/fonts/LICENSE`).
