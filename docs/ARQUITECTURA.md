# Un solo SingUp

## Producto principal

SingUp reúne servicio local, control y proyector en una aplicación para Windows y macOS. Pedidos se abre desde dispositivos de la misma red. Las correcciones y funcionalidades se desarrollan en una única base de código y un único repositorio: https://github.com/FacuAlonso/SingUp.

- `desktop.py`: inicio y cierre de la aplicación all-in-one.
- `apps/backend`: API, persistencia, cola, letras y estado compartido.
- `apps/frontend`: control, pedidos y pantalla web.
- `apps/frontend/shared` y `public/native-stage.mjs`: reloj, reproducción, letras y presentación reutilizables.
- `scripts/stage-browser.mjs`: proyector con navegador dedicado.
- `scripts/build.py`: paquetes de la misma aplicación para cada sistema y arquitectura.
- `.github/workflows/build.yml`: compilación unificada.

## Continuidad de instalaciones

El cambio de nombre conserva historial, releases y contratos existentes de la API. Los identificadores `SINGUP_*`, la base `singup.db`, los perfiles guardados y los accesos web mantienen continuidad. Las carpetas previas de Light se detectan para reutilizar las fiestas, ajustes y música existentes. Los archivos de inicio con el nombre anterior son delegaciones de compatibilidad.

La copia local del despliegue anterior queda como referencia y respaldo. El repositorio principal concentra el desarrollo; las correcciones se aplican al núcleo y sus interfaces compartidas.

## Posible SingUp Client

Un futuro SingUp Client podría conectarse a un SingUp existente usando la API y el protocolo de Stage actuales. Se desarrollaría dentro del mismo repositorio, reutilizando contratos y motor de presentación. Su alcance y distribución se definirán cuando haga falta. Esta unificación publica únicamente la aplicación principal SingUp.
