# balap-gp

Simulator balap motor 3D (Three.js + Vite + React).

## Model 3D motor (Ducati)

Model motor utama dimuat dari `public/models/ducati.gltf`
(salinan dari `bahan 3d/motor/ducati/ducati.gltf`). File glTF tersebut mereferensikan
buffer eksternal **`chassis104.bin`** (8,5 MB), jadi file itu wajib berada di
folder yang sama:

```
public/models/
├── ducati.gltf
└── chassis104.bin
```

Selama `chassis104.bin` belum ada, game otomatis memakai motor prosedural
cadangan di `src/game/bikeModel.ts` agar tetap bisa dimainkan.
