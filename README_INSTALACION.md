# Smart Bookmark Organizer Pro - Instalación

## 1) Cargar extensión en Chrome
1. Abre `chrome://extensions/`
2. Activa **Modo desarrollador** (arriba a la derecha)
3. Clic en **Cargar descomprimida**
4. Selecciona la carpeta:
   - `d:\todoooo\favpro\favpro`
5. Verifica que aparezca **Smart Bookmark Organizer Pro** en la lista

## 2) Uso rápido (Popup)
1. Clic en el ícono de la extensión
2. Usa el buscador rápido
3. Haz clic en cualquier bookmark para abrirlo
4. Presiona **Abrir dashboard completo** para gestión avanzada

## 3) Uso avanzado (Dashboard)
- Buscar por título/URL/dominio en tiempo real
- Agrupación automática por dominio
- Colapsar/expandir grupos
- Sidebar colapsable persistente entre sesiones
- Arrastrar bookmarks entre grupos para moverlos
- Arrastrar a la zona de drop en sidebar para crear carpeta nueva con ese bookmark
- Marcar como **Pinned** con estrella
- Click en **+ tag** para agregar etiquetas
- Modo **Selección** para operar varios bookmarks
- Acciones en lote: agregar tag, pinear, despinear y eliminar
- Botón **Eliminar duplicados** para limpieza automática
- Editar nombre y eliminar desde acciones de cada card
- Deshacer eliminación (individual y por lote)
- **Exportar config** para guardar pinned/tags/grupos colapsados en JSON
- **Importar config** para restaurar esa configuracion desde archivo JSON

### Atajos de teclado (Dashboard)
- `/` enfocar buscador
- `A` filtro Todos
- `P` filtro Pinned
- `U` filtro Duplicados
- `N` crear carpeta
- `M` activar/desactivar modo selección
- `R` recargar bookmarks
- `Ctrl + E` exportar configuracion
- `Ctrl + I` importar configuracion

## 4) Estructura de archivos
- `manifest.json`
- `popup.html`
- `popup.js`
- `dashboard.html`
- `dashboard.js`
- `sleek.css`
