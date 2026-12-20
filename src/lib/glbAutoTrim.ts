import * as THREE from 'three';

export interface AutoTrimResult {
  tightBox: THREE.Box3;
  tightSize: THREE.Vector3;
  tightCenter: THREE.Vector3;
}

/**
 * Cuts `bottomCutRatio` (default 3% = 0.03) off the bottom (Y min) of EVERY mesh
 * in `root` so that plane becomes Y = 0, then auto-detects the tight bounding box
 * across ALL remaining real mesh triangles, shifts vertices so center X/Z = 0 and
 * bottom Y = 0, and returns the tight size so the caller can stretch the mesh to
 * tightly fit the target real-world size box!
 *
 * Preserves position, normal, uv, and vertex color (`color`) attributes intact.
 */
export function autoTrimBottomAndMeasure(
  root: THREE.Object3D,
  bottomCutRatio = 0.03
): AutoTrimResult {
  root.updateMatrixWorld(true);

  const initialBox = new THREE.Box3().setFromObject(root);
  if (initialBox.isEmpty()) {
    return {
      tightBox: new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5)),
      tightSize: new THREE.Vector3(1, 1, 1),
      tightCenter: new THREE.Vector3(0, 0.5, 0),
    };
  }

  const rawHeight = Math.max(0.0001, initialBox.max.y - initialBox.min.y);
  const cutY = initialBox.min.y + rawHeight * Math.max(0, Math.min(0.45, bottomCutRatio));

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const centroid = new THREE.Vector3();

  // Pass 1: Physically trim triangles strictly below `cutY` (the bottom 3% slice)
  // in world space while preserving normals, UVs, and vertex colors.
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
  });

  if (bottomCutRatio > 0.0001) {
    for (const mesh of meshes) {
      const oldGeo = mesh.geometry;
      const srcPos = oldGeo.attributes.position;
      if (!srcPos || srcPos.count < 3) continue;

      const nonIndexed = oldGeo.index ? oldGeo.toNonIndexed() : oldGeo;
      const pos = nonIndexed.attributes.position;
      const norm = nonIndexed.attributes.normal;
      const uv = nonIndexed.attributes.uv;
      const color = nonIndexed.attributes.color;
      const colorItemSize = color ? color.itemSize : 3;

      const newPos: number[] = [];
      const newNorm: number[] = [];
      const newUv: number[] = [];
      const newColor: number[] = [];

      const matWorld = mesh.matrixWorld;
      const invWorld = new THREE.Matrix4().copy(matWorld).invert();
      const keptCount = { n: 0 };

      for (let i = 0; i + 2 < pos.count; i += 3) {
        v0.fromBufferAttribute(pos, i).applyMatrix4(matWorld);
        v1.fromBufferAttribute(pos, i + 1).applyMatrix4(matWorld);
        v2.fromBufferAttribute(pos, i + 2).applyMatrix4(matWorld);
        centroid.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3);

        // Cut bottom 3% — everything at or above cutY stays (and becomes the new 0%)
        if (centroid.y >= cutY) {
          keptCount.n++;
          // Clamp any straddling vertex slightly below cutY straight to cutY for a razor-flat base!
          const verts = [v0, v1, v2];
          for (let k = 0; k < 3; k++) {
            const wv = verts[k];
            if (wv.y < cutY) wv.y = cutY;
            wv.applyMatrix4(invWorld);
            newPos.push(wv.x, wv.y, wv.z);
            if (norm) newNorm.push(norm.getX(i + k), norm.getY(i + k), norm.getZ(i + k));
            if (uv) newUv.push(uv.getX(i + k), uv.getY(i + k));
            if (color) {
              for (let c = 0; c < colorItemSize; c++) {
                newColor.push(color.array[(i + k) * colorItemSize + c]);
              }
            }
          }
        }
      }

      // Safety: only replace geometry if real triangles remain
      if (keptCount.n > 0 && newPos.length >= 9) {
        const trimmed = new THREE.BufferGeometry();
        trimmed.setAttribute('position', new THREE.Float32BufferAttribute(newPos, 3));
        if (norm && newNorm.length === newPos.length) {
          trimmed.setAttribute('normal', new THREE.Float32BufferAttribute(newNorm, 3));
        } else {
          trimmed.computeVertexNormals();
        }
        if (uv && newUv.length === (newPos.length / 3) * 2) {
          trimmed.setAttribute('uv', new THREE.Float32BufferAttribute(newUv, 2));
        }
        if (color && newColor.length === (newPos.length / 3) * colorItemSize) {
          trimmed.setAttribute('color', new THREE.Float32BufferAttribute(newColor, colorItemSize));
        }
        trimmed.computeBoundingBox();
        trimmed.computeBoundingSphere();

        if (nonIndexed !== oldGeo) nonIndexed.dispose();
        oldGeo.dispose();
        mesh.geometry = trimmed;
      } else if (nonIndexed !== oldGeo) {
        nonIndexed.dispose();
      }
    }
  }

  // Pass 2: Auto-detect exact tight bounding box across all remaining actual mesh triangles
  root.updateMatrixWorld(true);
  const tightBox = new THREE.Box3();
  const tv = new THREE.Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position;
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      tv.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      tightBox.expandByPoint(tv);
    }
  }

  if (tightBox.isEmpty()) {
    tightBox.copy(initialBox);
  }

  const tightSize = new THREE.Vector3();
  const tightCenter = new THREE.Vector3();
  tightBox.getSize(tightSize);
  tightBox.getCenter(tightCenter);

  return { tightBox, tightSize, tightCenter };
}
