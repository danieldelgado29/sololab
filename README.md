# SoloLab V1.07
PWA independiente para estudiar audio local, repetir fragmentos A–B y ralentizar conservando la afinación. Diseño para iPhone, también usable desde escritorio.

## Instalación
- Servir el contenido completo de esta carpeta en un sitio HTTPS (por ejemplo, GitHub Pages).
- En Safari de iPhone: abrir la URL, Compartir → Añadir a pantalla de inicio.
- Abrir un audio desde Archivos (MP3, WAV o M4A, según los códecs del navegador). Los videos locales solo funcionan cuando el navegador puede decodificar su audio.
- Pulsar el botón Guardar si se quiere una copia en la biblioteca local; el archivo original no se modifica.
- El service worker precarga los recursos propios y permite usar el reproductor sin conexión después de la primera carga. La IA necesita descargar el modelo y el runtime al menos una vez; no se garantiza que el navegador conserve todo el caché indefinidamente.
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
- Transposición independiente y corrección fina de pitch no se incluyen aún.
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


### V1.03 · Onda continua, arrastrar y soltar, Pistas IA (beta)
- Onda de picos continua, canales estéreo separados cuando corresponde, resolución de decodificación visual 22.05 kHz.
- Arrastra desde Finder un archivo de audio/video local a cualquier parte de la ventana.
- Selecciona un loop de hasta 30 segundos o separa hasta 20 segundos desde el cursor sin loop. Se añade hasta 1.5 s de contexto en cada extremo y se recorta al intervalo elegido.
- HTDemucs 6s: guitarra, piano, batería, bajo, voz y otros. La inferencia se ejecuta localmente en un Web Worker con ONNX Runtime Web, sin subir audio. Primera descarga del modelo: 136 MB, más el runtime. Modelo fijado a una revisión y SHA-256; caché independiente del caché de la app. GitHub Pages no proporciona aislamiento entre orígenes: WASM de un solo hilo.
- La mezcla se abre como fragmento temporal con tiempos relativos a ese fragmento y loop completo inicialmente activo. Solo guitarra por defecto, con S/M, volumen por pista, mezcla general y exportación WAV. Volver al original recupera la canción, sus puntos A/B y el zoom. Los resultados de separación son temporales; exporta la mezcla para conservarla. La calidad de guitarra/piano no es perfecta y puede incluir otros instrumentos.
- La separación en Safari/iPhone físico necesita validación; si el dispositivo no tiene memoria suficiente, el procesamiento puede fallar o el sistema puede cerrar la página. La canción original no se altera. El reproductor sigue funcionando sin IA.
- Modelo MIT: https://huggingface.co/StemSplitio/htdemucs-6s-onnx (revisión 49df9b6989cf2150840ea65b0bef77a2e471b678). Arquitectura/entrenamiento: https://github.com/facebookresearch/demucs. Exportación ONNX MIT: https://github.com/StemSplit/demucs-onnx. Runtime MIT: https://github.com/microsoft/onnxruntime, versión 1.31.1.
- Prueba de algoritmos: `node tests/stems-core.mjs`. Prueba de extremo a extremo con los pesos auténticos y el runtime: descarga el ONNX de la revisión anterior, instala `onnxruntime-web@1.31.1`, define SOLOLAB_TEST_MODEL (archivo ONNX) y SOLOLAB_TEST_ORT (dist de ONNX Runtime), ejecuta `python tests/serve-model.py` y, en otra terminal con Playwright, `node tests/stems-browser.cjs`. Solo se usan señales de calibración, sin música.


### V1.04 · Biblioteca de separaciones
- Al terminar la inferencia, guarda automáticamente las seis pistas estéreo de 32 bits float en IndexedDB, sin recomprimir, junto con la referencia al archivo original. La copia original se guarda una sola vez.
- La base de datos existente se actualiza de versión 1 a 2 sin borrar canciones. Los metadatos se almacenan por separado de las muestras para que al abrir la biblioteca no se cargue todo el audio.
- Al reabrir SoloLab, recupera la última separación guardada; en Biblioteca → Separaciones IA se pueden abrir las anteriores, incluso sin internet o modelo. Separar otra vez exactamente el mismo intervalo del mismo archivo recupera la copia existente.
- Se conservan Solo/Mute, volumen, velocidad, afinación, loop, marcadores y zoom. Los proyectos separados y los archivos originales se gestionan de forma independiente; una canción con separaciones no puede eliminarse de la biblioteca hasta eliminar sus separaciones asociadas.
- La grabación original se conserva y los resultados de IA no se suben a la nube. Un fragmento de 30 segundos ocupa aproximadamente 61 MiB para las seis pistas PCM estéreo, además de la copia original si no estaba guardada. Espera a ver «Guardada ✓» antes de cerrar; los datos pueden desaparecer si se borran los datos del sitio o el navegador elimina almacenamiento. Para copias independientes, conserva tus archivos originales y usa Exportar mezcla.


### V1.05 · EQ paramétrico de guitarra
- Abre EQ junto al nombre Guitarra. Toca la gráfica para añadir hasta 12 bandas de campana y arrástralas para variar frecuencia (20 Hz–20 kHz) y ganancia (±18 dB); Q ajustable de 0.1 a 18. HP y LP independientes de 12 dB/oct, Bypass, Reset y borrado de banda. La curva usa la respuesta real de los filtros Web Audio.
- Las seis pistas se enrutan por canales estéreo independientes con ganancia y Solo/Mute en tiempo real. En navegadores compatibles se usa un WAV discreto de 12 canales con un único reloj; Safari/iOS usa seis WAV estéreo sincronizados. La pista original se reproduce sin EQ. Mover los nodos o cambiar volumen, Solo/Mute no recarga ni detiene el audio, tampoco a velocidad reducida. La onda muestra una referencia fija de la mezcla sin EQ, así no salta al editar. En mezclas con realces fuertes, reduce el volumen de guitarra si se produce saturación.
- Los ajustes del EQ se guardan con el proyecto de separación sin modificar sus muestras originales; exportar mezcla renderiza el EQ y evita clipping de exportación. Los archivos de la versión anterior se abren con EQ plano.
- Pruebas: iniciar `python tests/serve-fixture.py` en el directorio del proyecto, ejecutar `node tests/eq-browser.cjs` con Playwright y CHROMIUM_EXECUTABLE si corresponde. La prueba usa tonos de calibración generados localmente, mide el recorte real del EQ y la invariancia del acompañamiento, volumen, mute y solo en vivo, verifica continuidad a 80% y recuperación offline. El camino Safari se ejercita con detección iPhone simulada en Chromium (no constituye una prueba de WebKit ni de un iPhone físico).


### V1.06 · Apertura fluida del EQ
- El EQ es un panel flotante no modal: abrir/cerrar no desplaza la página ni redimensiona la onda.
- La curva se calcula con la función de transferencia digital de los biquads, sin crear un segundo contexto de audio ni filtros para dibujar. Se repinta solo cuando cambia la curva, la selección o el tamaño, como máximo una vez por frame.
- Los cambios de EQ siguen llegando al motor en tiempo real; solo se actualizan los parámetros modificados, y se agrupan las escrituras de preferencias durante el arrastre. Se conserva la mezcla, los loops y las separaciones ya guardadas.


### V1.07 · Loop no destructivo y motor iPhone/iPad
- Arrastrar un loop completo o cualquiera de sus bordes conserva el cursor, tanto en pausa como durante la reproducción. El nuevo final se aplica al cruzarlo; si queda detrás del cursor, la pista continúa al final del fragmento y luego vuelve a A. La selección nunca fuerza por sí misma un salto al inicio.
- En iPhone/iPad con AudioWorklet, las seis pistas PCM se leen desde un solo reloj de audio, con seis salidas estéreo sincronizadas, ganancia/Solo/Mute y EQ de guitarra en tiempo real. Los límites del loop se aplican muestra a muestra en el hilo de audio, no mediante seis búsquedas de archivos. El motor de escritorio permanece intacto. Para dispositivos sin AudioWorklet se conserva la ruta de compatibilidad anterior.
- La corrección de afinación móvil usa solapamiento con alineación de forma de onda (WSOLA) común a las doce señales; al 100% usa PCM directo, sin estiramiento. El contexto inicia la salida en el gesto de Play; no al abrir el EQ. Los archivos originales y las separaciones Float32 de la biblioteca no se modifican.
- Pruebas con señales de calibración: `tests/cycle-live.cjs` (redimensionamiento durante reproducción), `tests/eq-browser.cjs` (Chromium, incluidas rutas móviles con AudioWorklet, EQ al 80%, vueltas del loop al 100%, continuidad del render y recuperación offline), y `tests/mobile-engine-webkit.cjs` (WebKit WPE, motor real y EQ al 100% y 50%). WebKit Linux no equivale a un iPhone físico.
