# Lamborghini Veneno LP 750-4 — Experiencia Interactiva 360°

Página editorial interactiva en tonos claros dedicada al **Lamborghini Veneno LP 750-4 (Edición 50º Aniversario)**, inspirada en la presentación digital de Maserati MC20.

## Características
- **Visor 3D WebGL 360° sincronizado al scroll** desde el lado frontal (Three.js + modelo `veneno.glb`).
- **Animaciones mecánicas interactivas**: Puertas de Tijera, Tapa del Motor V12, Alerón Activo y Faros LED en Y.
- **Sintetizador acústico V12 (Web Audio API)** con tacómetro progresivo y visualizador de onda hasta 8.400 rpm.
- **Simulador de aceleración 0–355 km/h** manteniendo pulsada la barra espaciadora o el botón de lanzamiento.
- **Configurador Policromático 3D en vivo** con 6 acabados oficiales de Lamborghini.
- **Túnel de viento CFD interactivo** con control de velocidad y 3 posiciones de incidencia del alerón LMP.
- **Modos de conducción** (*Strada*, *Sport*, *Corsa*), explorador del monocasco CFRP y ficha técnica completa.

## Ejecución local
```bash
node server.mjs
```
Luego abre `http://localhost:4173`.
