# Nuestros momentos

App web para colorear por número con S Pen, dedo o ratón. Se instala desde el navegador y funciona sin internet.
Incluye 9 láminas y una página libre.

- Pincel con presión del S Pen, relleno por zona y borrador (también con el botón del S Pen).
- «No salirse de la zona» y «Resaltar zonas del color», activables en el menú.
- Dos dedos para acercar y mover. Al detectar el S Pen, la mano deja de pintar.
- Lo pintado se guarda solo, en cada dispositivo. No se envía a ningún servidor.

## Probar en la computadora

    python3 -m http.server 8000

## Publicar

Sitio estático en la raíz, sin compilación. En GitHub: Settings → Pages → Deploy from a branch → `main` / `(root)`.
Con una cuenta gratuita de GitHub, el repositorio tiene que ser público.

Al publicar cambios, aumenta `VERSION` en `sw.js` para que las apps instaladas se actualicen.

## Regenerar las láminas

    python3 tools/extraer.py cuadernillo.pdf

Tipografía: Poppins (SIL OFL, `fonts/LICENSE`).
