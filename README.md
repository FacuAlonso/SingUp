# SingUp

Repositorio principal: [FacuAlonso/SingUp](https://github.com/FacuAlonso/SingUp). SingUp es un único producto all-in-one para Windows y macOS. La base anteriormente llamada Light es la aplicación principal. [Estructura y evolución del proyecto](docs/ARQUITECTURA.md).

Karaoke para llevar: una computadora ejecuta la aplicación, el control y la pantalla del proyector. Los invitados piden desde una web en sus teléfonos. Incluye el control, los pedidos web y Stage en la misma instalación.

## Uso

**Windows:** descomprimir todo el ZIP y abrir `SingUp.exe` dentro de su carpeta. No copiar solamente el EXE. No hace falta instalar Python ni Node. Se usa Edge o Chrome del equipo. La versión ZIP incluye `portable.txt`: los datos se guardan en `SingUp-data` junto al ejecutable. Llevar toda la carpeta permite trasladar la configuración y la cola.

**macOS Tahoe:** usar el ZIP de la arquitectura correspondiente (Apple Silicon o Intel), descomprimir y copiar `SingUp.app` a Aplicaciones. Requiere Chrome o Edge instalado. La aplicación no está firmada ni notarizada con una cuenta Apple Developer: macOS puede pedir autorizar su apertura desde Privacidad y seguridad. La reproducción y proyección en el equipo de destino requieren prueba física.

1. Conectar el proyector y elegir **Extender escritorio** en el sistema.
2. Abrir SingUp. Se abre el control en el navegador. Contraseña inicial: `singup`; cambiarla en `.env` dentro de la carpeta de datos antes de usarlo en una red compartida.
3. Abrir **Proyector** o **Abrir pantalla** en el control. Mover esa ventana al proyector y usar el botón de pantalla completa de Stage. El control queda en la pantalla de la computadora.
4. **Cuenta YouTube** abre el perfil dedicado para iniciar sesión manualmente si es necesario. La sesión pertenece a ese equipo y no se incluye en GitHub ni en los ZIP.
5. Conectar los teléfonos al mismo Wi-Fi y usar la dirección `/request` mostrada en la aplicación. Permitir acceso en el firewall de Windows a redes privadas. La red no debe aislar los dispositivos entre sí.
6. En Configuración, revisar la URL de pedidos para el QR; si hay VPN o varias interfaces, elegir la IP de la red Wi-Fi. En una instalación nueva se propone una dirección local.
7. Mantener abierta la aplicación. Cerrarla detiene el servicio y su pantalla. No se necesitan un servidor ni un cliente Stage en otro equipo.

Internet es necesario para las fuentes externas existentes. Se incluyen las cuatro pistas de espera de esta copia local como biblioteca predeterminada; no se incluyen videos ni canciones de la cola. En Windows quedan en `waiting-music` junto al ejecutable; en macOS la biblioteca incluida se lee desde los recursos de la app y se puede complementar desde la carpeta del botón. Usar **Abrir música de espera** para acceder a la carpeta correcta. En Windows portable y en fuentes se lee `waiting-music` junto a la aplicación; también se conserva la lectura de `SingUp-data/waiting-music`. En macOS el botón abre `~/Library/Application Support/SingUp/waiting-music`; se reconocen además carpetas existentes junto a la `.app`. Los originales permanecen en su ubicación. `SINGUP_WAITING_MUSIC_DIR` permite elegir una carpeta exclusiva. No se garantiza que todos los videos externos estén disponibles.

## Letras opcionales y control del show

La búsqueda de letras sucede en segundo plano: las canciones avanzan por la cola y comienzan aunque no haya coincidencias, un proveedor falle o todavía esté buscando. Se espera únicamente a que el video esté listo y se respetan la espera y la cuenta regresiva configuradas. Una instalación anterior que guardó «no permitir sin letras» también adopta este comportamiento.

Los pedidos conservan el título y el canal del resultado elegido, sin depender de una segunda consulta de metadatos. Las versiones elegidas desde **Sin voz**, o con indicadores como karaoke, instrumental, lyrics, letra, subtítulos, sing-along, backing track o sin voz, arrancan con el overlay de SingUp oculto. Se siguen buscando letras para poder mostrarlas o sincronizarlas manualmente desde **Mostrar letra**. Este ajuste no modifica el texto incorporado al video.

En **Configuración → Presentación de letras**, **Tamaño de la letra** permite elegir entre 60% y 160% del tamaño propio de cada estilo. **Guardar y aplicar en vivo** actualiza todas las pantallas.

**Detener show** es una parada de emergencia de un solo clic, disponible en el encabezado del control y en la multivista. Frena el video, interrumpe la cuenta regresiva y mantiene el avance detenido, conservando la canción, su posición y la cola. La pantalla vuelve a bienvenida con música de espera. **Reproducir** retoma la canción; **Iniciar countdown** retoma con cuenta regresiva. La búsqueda de letras continúa y nunca requiere confirmar un inicio.

## Si en macOS funciona la búsqueda pero falla la carga

El paquete incluye certificados públicos para verificar las conexiones HTTPS de Python, sin depender de los certificados instalados en la computadora donde se compiló. Se mantiene la verificación de certificados y nombres de servidor. `SSL_CERT_FILE` y `SSL_CERT_DIR`, si se configuraron explícitamente, conservan prioridad.

Después de actualizar, cerrar y volver a abrir SingUp. Las solicitudes que ya quedaron con el título genérico «Canción de YouTube» deben agregarse de nuevo para recuperar sus datos. Si el problema continúa, copiar el error de **Admin → Sistema** después del intento y conservar `desktop.log`, `projector.log` y `stage-browser.log`, disponibles desde **Abrir carpeta de datos**. El aviso para abrir una app sin notarizar y un posible aviso de gestión de otras apps no confirman por sí solos la causa de un fallo de conexión.

## Datos y portabilidad

El botón **Abrir carpeta de datos** permite acceder a base SQLite, configuración `.env`, logs, música de espera y perfil del navegador. Por defecto: `%LOCALAPPDATA%/SingUp` en Windows y `~/Library/Application Support/SingUp` en macOS. `portable.txt` junto al ejecutable activa una carpeta `SingUp-data` adyacente; `SINGUP_DATA_DIR` permite elegir otra ubicación.

Para llevar una fiesta a otra computadora, cerrar primero SingUp y copiar la base `singup.db`, `.env` y `waiting-music` a la carpeta de datos nueva. No copiar el perfil `youtube-browser` entre Windows y macOS; iniciar sesión de nuevo. El proyecto original y sus datos no se modifican ni se importan automáticamente.

## Arquitectura de la aplicación

- Una aplicación de escritorio pequeña ejecuta un único servicio local y administra Stage. Sin Electron, contenedores ni servicio de Windows.
- Reutiliza el navegador del equipo. Node y Python se incluyen en los paquetes; no se incluye otro Chromium.
- Una preparación de letras simultánea, sin consultas de GPU mediante procesos externos y sin descubrimiento UDP activo.
- Las interfaces se cargan por separado; los teléfonos descargan Pedidos. Sin kiosco, teclado táctil ni galería de artistas.
- El diagnóstico se consulta únicamente al abrir Sistema.

Se conserva el motor de letras, los estilos, el control y el reloj existentes. El consumo real depende de la resolución, el navegador y el video; no es una reescritura del reproductor.

## Ejecutar desde fuentes

Python 3.12 con Tk y Node 22. Windows: ejecutar `INSTALAR-SINGUP.bat` y después `INICIAR-SINGUP.bat`. macOS: ejecutar `bash Instalar-SingUp.command` y `bash Iniciar-SingUp.command`. En fuentes se requieren Node y las dependencias npm para el proyector.

```text
python -m pytest apps/backend/tests tests
cd apps/frontend
npm test
npm run build
npm run test:e2e
```

## Construir paquetes

Instalar `requirements-build.txt`, ejecutar `npm ci` y `npm run build` en `apps/frontend` y luego `python scripts/build.py` desde la raíz. Construir en el sistema y arquitectura de destino. Los ZIP aparecen en `dist`. GitHub Actions construye Windows x64, macOS Apple Silicon e Intel y entrega los ZIP como artifacts en Actions. Los runners de macOS 26 están documentados por [GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). La compilación no sustituye la prueba física con el proyector.

## QR y prioridad de búsqueda

En el encabezado de Admin, **Mostrar QR / Ocultar QR** permite activar el QR durante las canciones, arriba a la derecha. También se puede guardar desde Configuración. El QR de bienvenida permanece disponible.

En el buscador de pedidos y en **Admin → Agregar pedidos**, cada persona elige **Con voz** (original), **Sin voz** (karaoke/instrumental) o **Cualquier versión** (relevancia). La elección es de esa búsqueda y no modifica a otros dispositivos. Cambiarla actualiza los resultados de la última búsqueda; **Buscar más** conserva esa misma versión. Se siguen buscando letras en todos los modos y se pueden sincronizar desde Admin.

Las cuatro pistas predeterminadas se mantienen explícitamente en Git; los demás archivos agregados a `waiting-music` siguen ignorados para no publicar bibliotecas nuevas por accidente.

## Pantalla completa en macOS

Al iniciar el navegador dedicado, SingUp configura su perfil para ocultar la barra de herramientas de Chrome en fullscreen. Cerrar SingUp y sus ventanas de Stage antes de actualizar; el cambio se aplica cuando vuelve a arrancar ese navegador. El botón de Stage conserva la pantalla completa al cambiar de canción y espera las transiciones de ventana. La barra de menús de macOS puede reaparecer al llevar el puntero al borde superior.

## Actualizar desde SingUp Light

La aplicación y los paquetes nuevos se llaman **SingUp**, y el repositorio conserva su historial y releases anteriores. En macOS, cerrar la aplicación anterior y abrir `SingUp.app`. SingUp reutiliza la carpeta anterior `~/Library/Application Support/SingUp-Light` cuando contiene datos y la nueva está vacía. En Windows sin modo portable se aplica el mismo criterio a `%LOCALAPPDATA%/SingUp-Light`.

En Windows portable, descomprimir `SingUp` junto a la carpeta anterior `SingUp-Light` permite detectar su `SingUp-data` y su música. El botón Abrir carpeta de datos muestra la ubicación utilizada. Cuando ambas ubicaciones ya contienen datos se usa la de SingUp; `SINGUP_DATA_DIR` permite elegir explícitamente otra. Las bases de fiestas permanecen en su ubicación, sin fusionarse automáticamente.

Los nombres anteriores de los scripts de inicio e instalación delegan en los nuevos accesos de SingUp para mantener los atajos existentes. `scripts/build.py` y los accesos `INSTALAR-SINGUP.bat`, `INICIAR-SINGUP.bat`, `Instalar-SingUp.command` e `Iniciar-SingUp.command` son las entradas principales.
