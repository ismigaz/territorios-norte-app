# Personas en el mapa

Editor de territorios con los puntos de ancianos (azul) y siervos ministeriales (morado). Incluye Norte, Bosque Oriental y Guaimaral y permite dibujar y editar polígonos, consultar quiénes quedan dentro y ver los conteos por grupo.

## Uso

Abre `index.html` directamente o usa GitHub Pages desde la raíz de `main`. El HTML incluye los estilos, las bibliotecas y los datos iniciales; el fondo de OpenStreetMap necesita internet.

Los cambios se guardan en `localStorage` de cada navegador, con la clave `fiddo-personas-territorios-v1`. Usa **Exportar copia** e **Importar copia** para respaldarlos o moverlos entre dispositivos. No se sincronizan con Google Maps ni con otros usuarios.

## Restaurar la aplicación anterior

El estado anterior completo está en el commit `af4d41fc06fdbcc66fa81d4f42d2f311a5b55324` (Compartir cuadras sin campaña). Para restaurar la app anterior, revierte el commit que reemplaza este editor. Los archivos de aquella app se conservan y el nuevo editor usa una clave de almacenamiento diferente.

## Alojamiento

- GitHub Pages: https://ismigaz.github.io/territorios-norte-app/
- Site privado: https://personas-territorios-norte.ismigaz2.chatgpt.site

La publicación de GitHub Pages y el código de este repositorio son públicos.
