# Формат runtime-пакета карты

Импортёр генерирует промежуточный manifest со статусом ready=false. Клиент не включает его автоматически, пока конвертация и проверка не завершены.

Для включения runtime-потока локальный manifest должен содержать:

- schema: vexorium.gtasa.map.v1
- ready: true
- tileSize: число
- tiles: массив объектов id/url
- models: массив объектов id/glb (GLB-экспорт DFF/TXD)
- externalData.roadGraph: путь к JSON с массивами nodes и edges
- externalData.collisionData: путь к JSON с массивом colliders
- externalData.waterData: путь к JSON с массивом areas
- worldAdapterVersion: версия совместимого игрового адаптера (в текущем релизе он ещё не включается)

Каждый тайл имеет schema vexorium.gtasa.tile.v1 и массив instances. Размещение содержит modelId, position=[x,y,z], quaternion=[x,y,z,w], interior и lodIndex. Ресурсная загрузка выполняется из локального каталога www/assets/gtasa/; сам каталог исключён из git и должен быть добавлен локально в приватную сборку.

Коллизии имеют осевые границы minX/minZ/maxX/maxZ. Конвертер должен также экспортировать дороги в том же пространстве координат. Включение только визуальных мешей без коллизий или дорожного графа запрещено: иначе персонаж и GPS продолжат использовать несовместимую геометрию.
