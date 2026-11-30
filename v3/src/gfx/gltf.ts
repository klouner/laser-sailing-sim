// Загрузчик glTF в том объёме, который нужен нашим моделям. Полный пакет '@babylonjs/loaders/glTF/2.0' тянет все
// расширения формата сразу (звук, интерактивность, OpenPBR и прочее) и весит в сжатом виде больше всей игры.
// Наши файлы из Blender используют два расширения: лак (корпус, катер) и преобразование текстурных координат.
// Появится в модели новое расширение — добавить его сюда, иначе загрузчик его молча пропустит.
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_clearcoat';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_texture_transform';
