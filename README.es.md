<p align="center"><img src="./docs/icon.svg" width="104" height="104" alt="ChatNotify"></p>

<h1 align="center">ChatNotify</h1>

<p align="center">Recibe un aviso en Telegram cuando termine una respuesta de ChatGPT o una tarea de Codex web.</p>

<p align="center"><a href="./README.md"><img src="./docs/en.svg" alt="Read in English" align="middle"></a> &nbsp; <strong>✓ Español</strong></p>

<p align="center">
  <a href="https://github.com/stranno/ChatNotify/releases/latest"><strong>↓ Descargar extensión</strong></a>
  &nbsp; · &nbsp; <a href="#instalación">Instalación</a>
  &nbsp; · &nbsp; <a href="#solución-de-problemas">Solución de problemas</a>
</p>

Deja la conversación abierta en Chrome o Edge y cambia de pestaña. ChatNotify puede enviarte el título, la duración y un botón para volver a la conversación. **La compatibilidad con Codex web es experimental** y cubre las conversaciones en `chatgpt.com/local/…` y las tareas en `chatgpt.com/codex/tasks/…`.

🟢 **ChatGPT** lleva un botón verde y 🔵 **Codex**, uno azul. El nombre del chat aparece en una línea propia sobre la duración. El color de los botones depende del cliente de Telegram. Para los avisos independientes de GitHub Actions, consulta la [plantilla opcional](./examples/telegram-actions.yml).

## Instalación

1. Descarga [ChatNotify-v0.2.3.zip](https://github.com/stranno/ChatNotify/releases/download/v0.2.3/ChatNotify-v0.2.3.zip) y descomprímelo en una carpeta permanente.
2. Abre `chrome://extensions` o `edge://extensions` y activa el **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y selecciona la carpeta que contiene `manifest.json`.
4. Abre ChatNotify desde el menú de extensiones y configura Telegram.

**¿Actualizas desde una versión anterior?** Descomprime los archivos nuevos en la misma carpeta y pulsa **Recargar** en la ficha de la extensión. Mantener la carpeta ayuda a conservar la configuración.

Necesitas Chromium 102 o posterior con soporte para Manifest V3. La interfaz de la extensión está en inglés. No necesitas servidor, clave de la API de OpenAI ni compilar el proyecto.

Al instalar o actualizar la extensión, ChatNotify usa el permiso `scripting` y el acceso a `https://chatgpt.com/*` para volver a activar el detector en las pestañas abiertas sin recargar la página. Si el navegador solicita permiso para ese sitio, concédelo para que funcione la detección. Si una respuesta ya estaba en curso, la duración se vuelve a contar desde la reconexión.

## Configurar Telegram

1. Crea un bot con [@BotFather](https://t.me/BotFather). Para un chat privado, abre el bot y envíale `/start`. Si es un grupo, añade el bot. Si es un canal, nómbralo administrador con permiso para publicar.
2. Introduce el token en **Bot token** y el identificador de destino en **Chat ID**. Copia el identificador exacto de la Bot API, incluido el signo.
3. Pulsa **Save & send test**. Así puedes comprobar el envío a Telegram incluso si los avisos automáticos están desactivados.

| Destino | Ejemplo |
| --- | --- |
| Chat privado | `123456789` |
| Grupo básico | `-123456789` |
| Canal o supergrupo | `-1001234567890` |
| Canal público | `@my_channel` |

En un enlace de canal privado como `https://t.me/c/1234567890/42`, el número central identifica el canal. La [fórmula de conversión de Telegram](https://core.telegram.org/api/bots/ids) es `-(1000000000000 + channel_id)`. En este ejemplo se obtiene `-1001234567890`. Aplica la fórmula solo al número del enlace.

## Comprobar los avisos automáticos

De forma predeterminada, ChatNotify avisa a partir de **30 segundos**, incluso con la pestaña en primer plano. Incluye el título y el enlace. Activa **Notify only when ChatGPT is not focused** para evitar avisos mientras consultas la pestaña.

Para hacer una prueba rápida, pon **Minimum response time** en `0`, deja desactivado el filtro de enfoque y guarda los cambios. Inicia una respuesta breve o abre una tarea de Codex en curso. Mantén abierta la pestaña. ChatNotify espera cinco segundos desde que desaparece el último botón de parada o indicador de generación visible. La duración se mide desde que la extensión detecta actividad y excluye esos cinco segundos.

## Solución de problemas

| Síntoma | Qué comprobar |
| --- | --- |
| Telegram devuelve `chat not found` | Revisa el identificador, la pertenencia del bot al chat, sus permisos y si enviaste `/start` al bot correcto. |
| La prueba llega, pero los avisos automáticos no | Si la reconexión falla, recarga la pestaña afectada. Revisa la duración mínima y el filtro de enfoque. Abre de nuevo los ajustes y consulta **Last Telegram request**. |
| El aviso se adelanta o se retrasa | Las pausas entre herramientas pueden ocultar los indicadores. El navegador también puede ralentizar las pestañas en segundo plano. Mantén una sola pestaña por tarea para evitar duplicados cuando no haya un identificador de mensaje nuevo. |
| El estado de entrega es incierto | Consulta Telegram antes de enviar una prueba. ChatNotify evita los reintentos automáticos porque Telegram podría haber aceptado el mensaje. |

Si pulsas un botón de parada reconocido, se cancela el aviso. Cerrar la pestaña, recargarla o cambiar de conversación puede interrumpir la detección. El aviso indica que la actividad ha terminado, incluso si la tarea ha fallado. Los cambios en la web pueden afectar a la detección. La extensión no cubre las aplicaciones de escritorio ni la terminal.

## Privacidad y desarrollo

ChatNotify observa los cambios de la interfaz en `https://chatgpt.com/*` sin consultas periódicas. Cada aviso que supera los filtros genera una petición a `https://api.telegram.org/*`. Se excluyen las preguntas y el cuerpo de las respuestas. Los títulos y enlaces pueden revelar datos sensibles a los miembros del chat de destino. Puedes desactivar ambos campos por separado.

El permiso `storage` permite guardar localmente el token, el identificador del chat, los ajustes, los identificadores de avisos recientes y el estado de entrega. Solo los componentes privilegiados de la extensión pueden acceder a estos datos. Las credenciales no se sincronizan ni se cifran en disco. Nunca compartas el token.

Ejecuta `node --test` desde la raíz del repositorio con Node.js 22 o posterior. No hay que instalar dependencias.

ChatNotify es un proyecto independiente de OpenAI y Telegram.
