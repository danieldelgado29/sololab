# SoloLab V1.02
PWA independiente para estudiar audio local, repetir fragmentos A–B y ralentizar conservando la afinación. Diseño para iPhone, también usable desde escritorio.

## Instalación
- Servir el contenido completo de esta carpeta en un sitio HTTPS (por ejemplo, GitHub Pages).
- En Safari de iPhone: abrir la URL, Compartir → Añadir a pantalla de inicio.
- Abrir un audio desde Archivos (MP3, WAV o M4A, según los códecs del navegador). Los videos locales solo funcionan cuando el navegador puede decodificar su audio.
- Pulsar el botón Guardar si se quiere una copia en la biblioteca local; el archivo original no se modifica.
- El service worker precarga todos los recursos propios y permite usar la PWA sin conexión después de la primera carga.
- No se suben archivos de audio, ni se descargan canciones de servicios externos.

## Controles
- Pulsa sobre la forma de onda o la regla de tiempo para buscar. Arrastra sobre la barra de ciclo superior para seleccionar un loop; arrastra los bordes para ajustar y el centro para mover todo el fragmento. Pellizca la forma de onda con dos dedos para ampliar o reducir, y desliza horizontalmente cuando está ampliada. La barra y regla siguen la ventana visible de la forma de onda.
- Fija A/B con sus botones en la posición de reproducción; edita las marcas temporales manualmente o usa los botones de ajuste de ±50 ms.
- Repite con el interruptor Loop A–B. Cambiar la velocidad modifica la duración de reproducción del loop sin cambiar sus puntos A/B en la grabación. Velocidad de 25% a 150%, afinación conservada mediante el motor de reproducción del navegador.
- Guarda loops por archivo. La biblioteca local usa IndexedDB; los ajustes y los loops usan localStorage.
- Teclado (fuera de campos): espacio reproducir/pausar; A/B fijar puntos; L loop; flechas buscar ±1 segundo.

## Limitaciones V1
- Los loops usan búsqueda del reproductor HTMLMediaElement e inspección de posición; no son de precisión a nivel de muestra ni garantizan transición sin huecos.
- La calidad de time stretch y los formatos de audio dependen del navegador. Validar en Safari iOS físico.
- Límite de archivo 250 MB; archivos largos pueden consumir memoria durante la decodificación.
- IndexedDB/localStorage pueden ser eliminados por el sistema o el usuario; guarda tus originales.
- Transposición independiente, corrección fina de pitch y separación instrumental no se incluyen aún.
- No contiene música de ejemplo; importa material propio o autorizado.

## Servir localmente
```sh
python3 -m http.server 8080
```
Abrir http://localhost:8080. Para publicar en GitHub Pages, usar rama main, directorio raíz, o el workflow de Pages.

## Dependencias
WaveSurfer.js 7.12.12, incluidas las regiones, vendorizado localmente bajo BSD 3-Clause. Fuente: https://github.com/katspaugh/wavesurfer.js. Licencia: vendor/WAVESURFER-LICENSE.txt.

### V1.02 · Controles Mac y ciclo
- Pellizco del trackpad: eventos Ctrl+rueda y GestureEvent dirigidos al zoom de la onda, conservando su ancla.
- Espacio y botón central alternan reproducir/detener; Inicio vuelve al punto A activo o al inicio.
- Velocidad en pasos de 5%, selector directo, del 25% al 150%.
- Clic en el ciclo alterna activo ámbar/desactivado gris, conservando los límites A/B.
