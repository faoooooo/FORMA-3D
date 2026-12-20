import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, Grid, OrbitControls } from '@react-three/drei';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  X,
  Crop,
  Eraser,
  PaintBucket,
  Paintbrush,
  RotateCw,
  Undo2,
  Sparkles,
  Check,
  Loader2,
  MousePointer,
  Trash2,
  Layers,
  Eye,
  EyeOff,
  Scissors,
} from 'lucide-react';
import type { ColorPalette } from '../../../shared/types';
import { formatLength } from '../../../shared/geometry';
import { apiUploadGlb } from '../../lib/api';
import { resolveModelLoadUrl, saveGlbToBrowser } from '../../lib/modelStore';
import { autoTrimBottomAndMeasure } from '../../lib/glbAutoTrim';

type EditorTool = 'orbit' | 'parts' | 'crop' | 'erase' | 'bucket' | 'brush';

interface EditableMeshBundle {
  group: THREE.Group;
  dims: { width: number; depth: number; height: number };
  triCount: number;
}

interface TextureCanvasInfo {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  flipY: boolean;
}

interface PartSnapshot {
  name: string;
  geometry: THREE.BufferGeometry;
  canvas: ImageData;
  visible: boolean;
}

interface Snapshot {
  parts: PartSnapshot[];
  dims: { width: number; depth: number; height: number };
}

interface GlbEditorModalProps {
  modelUrl: string;
  initialDimensions: { width: number; depth: number; height: number };
  unit: 'imperial' | 'metric';
  activePalette?: ColorPalette;
  autoTrimBottom?: boolean;
  onClose: () => void;
  onSave: (result: {
    modelUrl: string;
    dimensions: { width: number; depth: number; height: number };
  }) => void;
}

const TEX_SIZE = 1024;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.substring(0, 2), 16) || 0,
    parseInt(clean.substring(2, 4), 16) || 0,
    parseInt(clean.substring(4, 6), 16) || 0,
  ];
}

// Convert any mesh's material map (or solid color) into an editable 1024x1024 CanvasTexture
function attachEditableCanvasTexture(mesh: THREE.Mesh): TextureCanvasInfo {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const stdMat = (origMat instanceof THREE.MeshStandardMaterial
    ? origMat.clone()
    : new THREE.MeshStandardMaterial({ color: '#d6cfc5', roughness: 0.65 })) as THREE.MeshStandardMaterial;

  let flipY = false;

  if (stdMat.map && stdMat.map.image) {
    flipY = stdMat.map.flipY;
    try {
      ctx.drawImage(stdMat.map.image as CanvasImageSource, 0, 0, TEX_SIZE, TEX_SIZE);
    } catch {
      ctx.fillStyle = `#${stdMat.color.getHexString()}`;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    }
  } else {
    // Preserve vertex color average when no image texture exists so color isn't wiped to white!
    const colAttr = mesh.geometry.attributes.color;
    if (colAttr && colAttr.count > 0) {
      let r = 0;
      let g = 0;
      let b = 0;
      const step = Math.max(1, Math.floor(colAttr.count / 1200));
      let n = 0;
      for (let i = 0; i < colAttr.count; i += step) {
        r += colAttr.getX(i);
        g += colAttr.getY(i);
        b += colAttr.getZ(i);
        n++;
      }
      const avg = new THREE.Color(r / n, g / n, b / n);
      ctx.fillStyle = `#${avg.getHexString()}`;
    } else {
      ctx.fillStyle = `#${stdMat.color.getHexString()}`;
    }
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  }

  // Ensure UVs exist so Paint Bucket & Brush always work even on untextured shape-only GLBs!
  const geom = mesh.geometry;
  if (!geom.attributes.uv) {
    const pos = geom.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
    const sz = new THREE.Vector3();
    box.getSize(sz);
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) - box.min.x) / Math.max(0.001, sz.x);
      const v = (pos.getY(i) - box.min.y) / Math.max(0.001, sz.y);
      uvs[i * 2] = Math.max(0, Math.min(1, u));
      uvs[i * 2 + 1] = Math.max(0, Math.min(1, v));
    }
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = flipY;
  texture.needsUpdate = true;

  stdMat.map = texture;
  stdMat.color.set('#ffffff');
  // Keep vertex colors active if the mesh has them and no raster map was present
  stdMat.vertexColors = Boolean(!origMat || !((origMat as THREE.MeshStandardMaterial).map) ? mesh.geometry.attributes.color : false);
  stdMat.needsUpdate = true;
  mesh.material = stdMat;

  return { canvas, ctx, texture, flipY };
}

// Compute tight active world-meter bounding box across all VISIBLE meshes & re-center X/Z=0 and bottom Y=0 WITHOUT stretching!
function recenterAndMeasureActiveBounds(group: THREE.Group): {
  width: number;
  depth: number;
  height: number;
  triCount: number;
} {
  const box = new THREE.Box3();
  let triCount = 0;
  const v = new THREE.Vector3();

  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj.visible) {
      const mesh = obj as THREE.Mesh;
      const pos = mesh.geometry.attributes.position;
      if (!pos || pos.count === 0) return;
      triCount += Math.floor(pos.count / 3);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        box.expandByPoint(v);
      }
    }
  });

  if (box.isEmpty()) {
    return { width: 0.1, depth: 0.1, height: 0.1, triCount: 0 };
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  // Shift every vertex so center X/Z = 0 and bottom Y = 0 — NEVER scales vertices!
  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const pos = mesh.geometry.attributes.position;
      if (!pos || pos.count === 0) return;
      for (let i = 0; i < pos.count; i++) {
        pos.setXYZ(
          i,
          pos.getX(i) - center.x,
          pos.getY(i) - box.min.y,
          pos.getZ(i) - center.z
        );
      }
      pos.needsUpdate = true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
  });

  return {
    width: Math.max(0.05, Number(size.x.toFixed(3))),
    depth: Math.max(0.05, Number(size.z.toFixed(3))),
    height: Math.max(0.05, Number(size.y.toFixed(3))),
    triCount,
  };
}

// Rebuild a non-indexed BufferGeometry keeping only triangles matching predicate(v0, v1, v2, centroid)
function filterGeometryTriangles(
  geom: THREE.BufferGeometry,
  keepPredicate: (v0: THREE.Vector3, v1: THREE.Vector3, v2: THREE.Vector3, centroid: THREE.Vector3) => boolean
): THREE.BufferGeometry {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom;
  const pos = nonIndexed.attributes.position;
  const norm = nonIndexed.attributes.normal;
  const uv = nonIndexed.attributes.uv;

  const newPos: number[] = [];
  const newNorm: number[] = [];
  const newUv: number[] = [];

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const c = new THREE.Vector3();

  for (let i = 0; i + 2 < pos.count; i += 3) {
    v0.fromBufferAttribute(pos, i);
    v1.fromBufferAttribute(pos, i + 1);
    v2.fromBufferAttribute(pos, i + 2);
    c.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3);

    if (keepPredicate(v0, v1, v2, c)) {
      for (let k = 0; k < 3; k++) {
        newPos.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
        if (norm) newNorm.push(norm.getX(i + k), norm.getY(i + k), norm.getZ(i + k));
        if (uv) newUv.push(uv.getX(i + k), uv.getY(i + k));
      }
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(newPos, 3));
  if (norm && newNorm.length === newPos.length) {
    out.setAttribute('normal', new THREE.Float32BufferAttribute(newNorm, 3));
  } else {
    out.computeVertexNormals();
  }
  if (uv && newUv.length === (newPos.length / 3) * 2) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(newUv, 2));
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

// Fast canvas flood-fill (Paint Bucket) at UV coordinates with color tolerance
function floodFillTextureCanvas(
  info: TextureCanvasInfo,
  uv: THREE.Vector2,
  hexColor: string,
  tolerance: number
) {
  const { ctx, texture, flipY } = info;
  const w = TEX_SIZE;
  const h = TEX_SIZE;
  const startX = Math.max(0, Math.min(w - 1, Math.floor(uv.x * w)));
  const startY = Math.max(
    0,
    Math.min(h - 1, Math.floor((flipY ? 1 - uv.y : uv.y) * h))
  );

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const [fillR, fillG, fillB] = hexToRgb(hexColor);

  const startIdx = (startY * w + startX) * 4;
  const targetR = data[startIdx];
  const targetG = data[startIdx + 1];
  const targetB = data[startIdx + 2];

  // Already same color
  if (
    Math.abs(targetR - fillR) < 3 &&
    Math.abs(targetG - fillG) < 3 &&
    Math.abs(targetB - fillB) < 3
  ) {
    return;
  }

  const tolSq = tolerance * tolerance * 3;
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  stack[sp++] = startY * w + startX;
  visited[startY * w + startX] = 1;

  while (sp > 0) {
    const p = stack[--sp];
    const idx = p * 4;
    const dr = data[idx] - targetR;
    const dg = data[idx + 1] - targetG;
    const db = data[idx + 2] - targetB;
    if (dr * dr + dg * dg + db * db > tolSq) continue;

    data[idx] = fillR;
    data[idx + 1] = fillG;
    data[idx + 2] = fillB;
    data[idx + 3] = 255;

    const x = p % w;
    const y = (p - x) / w;

    if (x > 0 && !visited[p - 1]) {
      visited[p - 1] = 1;
      stack[sp++] = p - 1;
    }
    if (x < w - 1 && !visited[p + 1]) {
      visited[p + 1] = 1;
      stack[sp++] = p + 1;
    }
    if (y > 0 && !visited[p - w]) {
      visited[p - w] = 1;
      stack[sp++] = p - w;
    }
    if (y < h - 1 && !visited[p + w]) {
      visited[p + w] = 1;
      stack[sp++] = p + w;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  texture.needsUpdate = true;
}

// 3D Paint Brush: paints UV triangles of all triangles within brushRadius of hitPoint (works across UV seams!)
function paintBrushOnMesh(
  mesh: THREE.Mesh,
  info: TextureCanvasInfo,
  hitPoint: THREE.Vector3,
  brushRadius: number,
  hexColor: string
) {
  const pos = mesh.geometry.attributes.position;
  const uv = mesh.geometry.attributes.uv;
  if (!pos || !uv) return;

  const { ctx, texture, flipY } = info;
  const rSq = brushRadius * brushRadius;
  const c = new THREE.Vector3();
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  ctx.fillStyle = hexColor;
  ctx.strokeStyle = hexColor;
  ctx.lineWidth = 2;

  let paintedAny = false;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    v0.fromBufferAttribute(pos, i);
    v1.fromBufferAttribute(pos, i + 1);
    v2.fromBufferAttribute(pos, i + 2);
    c.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3);

    if (c.distanceToSquared(hitPoint) <= rSq) {
      const u0 = uv.getX(i) * TEX_SIZE;
      const t0 = (flipY ? 1 - uv.getY(i) : uv.getY(i)) * TEX_SIZE;
      const u1 = uv.getX(i + 1) * TEX_SIZE;
      const t1 = (flipY ? 1 - uv.getY(i + 1) : uv.getY(i + 1)) * TEX_SIZE;
      const u2 = uv.getX(i + 2) * TEX_SIZE;
      const t2 = (flipY ? 1 - uv.getY(i + 2) : uv.getY(i + 2)) * TEX_SIZE;

      ctx.beginPath();
      ctx.moveTo(u0, t0);
      ctx.lineTo(u1, t1);
      ctx.lineTo(u2, t2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      paintedAny = true;
    }
  }

  if (paintedAny) {
    texture.needsUpdate = true;
  }
}

export const GlbEditorModal: React.FC<GlbEditorModalProps> = ({
  modelUrl,
  initialDimensions,
  unit,
  activePalette,
  autoTrimBottom = true,
  onClose,
  onSave,
}) => {
  const [bundle, setBundle] = useState<EditableMeshBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [tool, setTool] = useState<EditorTool>('parts');
  const [selectedPartIdx, setSelectedPartIdx] = useState<number | null>(null);
  const [partsVersion, setPartsVersion] = useState(0);
  const [paintColor, setPaintColor] = useState('#d8cfc2');
  const [bucketTolerance, setBucketTolerance] = useState(42);
  const [brushRadius, setBrushRadius] = useState(0.08);
  const [hoverPoint, setHoverPoint] = useState<THREE.Vector3 | null>(null);
  const [isPointerDown, setIsPointerDown] = useState(false);

  // Normalized 0..1 crop bounds across the current active model space
  const [crop, setCrop] = useState({
    minX: 0,
    maxX: 1,
    minY: 0,
    maxY: 1,
    minZ: 0,
    maxZ: 1,
  });

  const texMapRef = useRef<Map<THREE.Mesh, TextureCanvasInfo>>(new Map());
  const meshesRef = useRef<THREE.Mesh[]>([]);
  const undoStackRef = useRef<Snapshot[]>([]);
  const [undoCount, setUndoCount] = useState(0);

  // Load GLB & bake exact real-world meter coordinates directly into vertices!
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    const loader = new GLTFLoader();

    (async () => {
      let loadableUrl = modelUrl;
      try {
        loadableUrl = await resolveModelLoadUrl(modelUrl);
      } catch (err) {
        console.error('GLB editor resolve failed:', err);
        if (active) {
          setLoadError('Could not load .GLB mesh from storage.');
          setLoading(false);
        }
        return;
      }
      if (!active) return;

      loader.load(
        loadableUrl,
        (gltf) => {
        if (!active) return;
        const root = gltf.scene.clone(true);
        root.updateMatrixWorld(true);

        // Apply the exact same 3% bottom crop + tight triangle auto-fit used on spawn
        const { tightBox: rawBox, tightSize: rawSize, tightCenter: rawCenter } =
          autoTrimBottomAndMeasure(root, autoTrimBottom ? 0.03 : 0);

        const sx = initialDimensions.width / Math.max(0.001, rawSize.x);
        const sy = initialDimensions.height / Math.max(0.001, rawSize.y);
        const sz = initialDimensions.depth / Math.max(0.001, rawSize.z);

        // Bake exact real-world meter coordinates into clean flat meshes inside a fresh Group
        const cleanGroup = new THREE.Group();
        const meshes: THREE.Mesh[] = [];
        const texMap = new Map<THREE.Mesh, TextureCanvasInfo>();

        root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const origMesh = obj as THREE.Mesh;
            const bakedGeom = origMesh.geometry.index
              ? origMesh.geometry.toNonIndexed()
              : origMesh.geometry.clone();

            // Apply world matrix -> center -> scale into exact real-world meters
            bakedGeom.applyMatrix4(origMesh.matrixWorld);
            const pos = bakedGeom.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              pos.setXYZ(
                i,
                (pos.getX(i) - rawCenter.x) * sx,
                (pos.getY(i) - rawBox.min.y) * sy,
                (pos.getZ(i) - rawCenter.z) * sz
              );
            }
            pos.needsUpdate = true;
            bakedGeom.computeVertexNormals();
            bakedGeom.computeBoundingBox();
            bakedGeom.computeBoundingSphere();

            const newMesh = new THREE.Mesh(bakedGeom, origMesh.material);
            newMesh.name = origMesh.name || `Part ${meshes.length + 1}`;
            newMesh.castShadow = true;
            newMesh.receiveShadow = true;

            const texInfo = attachEditableCanvasTexture(newMesh);
            texMap.set(newMesh, texInfo);
            meshes.push(newMesh);
            cleanGroup.add(newMesh);
          }
        });

        texMapRef.current = texMap;
        meshesRef.current = meshes;
        setSelectedPartIdx(meshes.length > 0 ? 0 : null);
        setPartsVersion((v) => v + 1);
        const measured = recenterAndMeasureActiveBounds(cleanGroup);

        setBundle({
          group: cleanGroup,
          dims: { width: measured.width, depth: measured.depth, height: measured.height },
          triCount: measured.triCount,
        });
        setLoading(false);
      },
      undefined,
      (err) => {
        console.error('GLB editor load failed:', err);
        if (active) {
          setLoadError('Could not load .GLB mesh for editing.');
          setLoading(false);
        }
      }
      );
    })();

    return () => {
      active = false;
    };
  }, [modelUrl, initialDimensions.width, initialDimensions.depth, initialDimensions.height]);

  const pushUndoSnapshot = useCallback(() => {
    if (!bundle) return;
    const parts: PartSnapshot[] = meshesRef.current.map((m, i) => {
      const info = texMapRef.current.get(m)!;
      return {
        name: m.name || `Part ${i + 1}`,
        geometry: m.geometry.clone(),
        canvas: info.ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE),
        visible: m.visible,
      };
    });
    undoStackRef.current.push({
      parts,
      dims: { ...bundle.dims },
    });
    if (undoStackRef.current.length > 15) undoStackRef.current.shift();
    setUndoCount(undoStackRef.current.length);
  }, [bundle]);

  const handleUndo = () => {
    const snap = undoStackRef.current.pop();
    if (!snap || !bundle) return;

    // Clear existing group meshes & rebuild cleanly from snapshot (supports part splits & deletions!)
    meshesRef.current.forEach((m) => {
      bundle.group.remove(m);
      m.geometry.dispose();
    });
    const nextMeshes: THREE.Mesh[] = [];
    const nextTexMap = new Map<THREE.Mesh, TextureCanvasInfo>();

    snap.parts.forEach((ps) => {
      const m = new THREE.Mesh(ps.geometry, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 }));
      m.name = ps.name;
      m.visible = ps.visible;
      m.castShadow = true;
      m.receiveShadow = true;
      const info = attachEditableCanvasTexture(m);
      info.ctx.putImageData(ps.canvas, 0, 0);
      info.texture.needsUpdate = true;
      nextTexMap.set(m, info);
      nextMeshes.push(m);
      bundle.group.add(m);
    });

    meshesRef.current = nextMeshes;
    texMapRef.current = nextTexMap;
    setSelectedPartIdx(nextMeshes.length > 0 ? 0 : null);
    setPartsVersion((v) => v + 1);

    const measured = recenterAndMeasureActiveBounds(bundle.group);
    setBundle({ ...bundle, dims: snap.dims, triCount: measured.triCount });
    setUndoCount(undoStackRef.current.length);
    setCrop({ minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 });
  };

  // Helper: split a mesh into N new child parts given per-triangle bucket IDs
  const commitMeshSplit = (sourceMesh: THREE.Mesh, bucketIds: Int32Array, labelPrefix: string) => {
    if (!bundle) return;
    const srcInfo = texMapRef.current.get(sourceMesh);
    if (!srcInfo) return;
    const srcImg = srcInfo.ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);

    const nonIndexed = sourceMesh.geometry.index
      ? sourceMesh.geometry.toNonIndexed()
      : sourceMesh.geometry;
    const pos = nonIndexed.attributes.position;
    const norm = nonIndexed.attributes.normal;
    const uv = nonIndexed.attributes.uv;
    const triCount = Math.floor(pos.count / 3);

    const buckets = new Map<number, { p: number[]; n: number[]; u: number[] }>();
    for (let t = 0; t < triCount; t++) {
      const b = bucketIds[t];
      let arr = buckets.get(b);
      if (!arr) {
        arr = { p: [], n: [], u: [] };
        buckets.set(b, arr);
      }
      for (let k = 0; k < 3; k++) {
        const vi = t * 3 + k;
        arr.p.push(pos.getX(vi), pos.getY(vi), pos.getZ(vi));
        if (norm) arr.n.push(norm.getX(vi), norm.getY(vi), norm.getZ(vi));
        if (uv) arr.u.push(uv.getX(vi), uv.getY(vi));
      }
    }

    // Keep largest parts (up to 12) so tiny stray slivers merge or don't spam list
    const sorted = Array.from(buckets.values())
      .filter((b) => b.p.length >= 9)
      .sort((a, b) => b.p.length - a.p.length)
      .slice(0, 12);
    if (sorted.length <= 1) return;

    pushUndoSnapshot();

    const oldIdx = meshesRef.current.indexOf(sourceMesh);
    bundle.group.remove(sourceMesh);
    sourceMesh.geometry.dispose();

    const created: THREE.Mesh[] = [];
    sorted.forEach((b, idx) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      if (b.n.length === b.p.length) {
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      } else {
        geo.computeVertexNormals();
      }
      if (b.u.length === (b.p.length / 3) * 2) {
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 }));
      m.name = `${labelPrefix} ${idx + 1}`;
      m.castShadow = true;
      m.receiveShadow = true;
      const info = attachEditableCanvasTexture(m);
      info.ctx.putImageData(srcImg, 0, 0);
      info.texture.needsUpdate = true;
      texMapRef.current.set(m, info);
      bundle.group.add(m);
      created.push(m);
    });

    const nextMeshes = [...meshesRef.current];
    if (oldIdx >= 0) {
      nextMeshes.splice(oldIdx, 1, ...created);
    } else {
      nextMeshes.push(...created);
    }
    meshesRef.current = nextMeshes;
    setSelectedPartIdx(oldIdx >= 0 ? oldIdx : 0);
    setPartsVersion((v) => v + 1);
    const measured = recenterAndMeasureActiveBounds(bundle.group);
    setBundle({
      group: bundle.group,
      dims: { width: measured.width, depth: measured.depth, height: measured.height },
      triCount: measured.triCount,
    });
  };

  // Split disconnected sub-components of the selected part (e.g. separate legs, cushions, hardware)
  const handleSplitDisconnectedParts = () => {
    const target =
      (selectedPartIdx !== null ? meshesRef.current[selectedPartIdx] : meshesRef.current[0]) || null;
    if (!target) return;
    const pos = target.geometry.attributes.position;
    const triCount = Math.floor(pos.count / 3);
    if (triCount < 10) return;

    const parent = new Int32Array(triCount);
    for (let i = 0; i < triCount; i++) parent[i] = i;
    const find = (a: number): number => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]];
        a = parent[a];
      }
      return a;
    };
    const union = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };

    const cellMap = new Map<string, number>();
    const cellSz = 0.015;
    for (let t = 0; t < triCount; t++) {
      for (let k = 0; k < 3; k++) {
        const vi = t * 3 + k;
        const key = `${Math.round(pos.getX(vi) / cellSz)},${Math.round(pos.getY(vi) / cellSz)},${Math.round(pos.getZ(vi) / cellSz)}`;
        const prev = cellMap.get(key);
        if (prev !== undefined) union(t, prev);
        else cellMap.set(key, t);
      }
    }

    const buckets = new Int32Array(triCount);
    for (let t = 0; t < triCount; t++) buckets[t] = find(t);
    commitMeshSplit(target, buckets, 'Part');
  };

  // Split watertight AI-generated single mesh into distinct color/material regions (k-means in RGB + height!)
  const handleSplitByColorRegions = (kClusters = 4) => {
    const target =
      (selectedPartIdx !== null ? meshesRef.current[selectedPartIdx] : meshesRef.current[0]) || null;
    if (!target) return;
    const info = texMapRef.current.get(target);
    const pos = target.geometry.attributes.position;
    const uv = target.geometry.attributes.uv;
    if (!info || !pos || !uv) return;
    const triCount = Math.floor(pos.count / 3);
    if (triCount < 20) return;

    const imgData = info.ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
    // Feature vector per triangle: [r, g, b, normY*120]
    const feats = new Float32Array(triCount * 4);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanY = Math.max(0.01, maxY - minY);

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const u = (uv.getX(i0) + uv.getX(i0 + 1) + uv.getX(i0 + 2)) / 3;
      const v = (uv.getY(i0) + uv.getY(i0 + 1) + uv.getY(i0 + 2)) / 3;
      const px = Math.max(0, Math.min(TEX_SIZE - 1, Math.floor(u * TEX_SIZE)));
      const py = Math.max(0, Math.min(TEX_SIZE - 1, Math.floor((info.flipY ? 1 - v : v) * TEX_SIZE)));
      const pIdx = (py * TEX_SIZE + px) * 4;
      const cy = (pos.getY(i0) + pos.getY(i0 + 1) + pos.getY(i0 + 2)) / 3;
      feats[t * 4] = imgData[pIdx];
      feats[t * 4 + 1] = imgData[pIdx + 1];
      feats[t * 4 + 2] = imgData[pIdx + 2];
      feats[t * 4 + 3] = ((cy - minY) / spanY) * 95;
    }

    // Initialize K evenly spaced centroids
    const centroids = Array.from({ length: kClusters }, (_, c) => {
      const sampleT = Math.min(triCount - 1, Math.floor(((c + 0.5) / kClusters) * triCount));
      return [
        feats[sampleT * 4],
        feats[sampleT * 4 + 1],
        feats[sampleT * 4 + 2],
        feats[sampleT * 4 + 3],
      ];
    });

    const assign = new Int32Array(triCount);
    for (let iter = 0; iter < 6; iter++) {
      const sums = Array.from({ length: kClusters }, () => [0, 0, 0, 0, 0]);
      for (let t = 0; t < triCount; t++) {
        let bestC = 0;
        let bestD = Infinity;
        const r = feats[t * 4];
        const g = feats[t * 4 + 1];
        const b = feats[t * 4 + 2];
        const y = feats[t * 4 + 3];
        for (let c = 0; c < kClusters; c++) {
          const dr = r - centroids[c][0];
          const dg = g - centroids[c][1];
          const db = b - centroids[c][2];
          const dy = y - centroids[c][3];
          const d = dr * dr + dg * dg + db * db + dy * dy;
          if (d < bestD) {
            bestD = d;
            bestC = c;
          }
        }
        assign[t] = bestC;
        sums[bestC][0] += r;
        sums[bestC][1] += g;
        sums[bestC][2] += b;
        sums[bestC][3] += y;
        sums[bestC][4] += 1;
      }
      for (let c = 0; c < kClusters; c++) {
        if (sums[c][4] > 0) {
          centroids[c][0] = sums[c][0] / sums[c][4];
          centroids[c][1] = sums[c][1] / sums[c][4];
          centroids[c][2] = sums[c][2] / sums[c][4];
          centroids[c][3] = sums[c][3] / sums[c][4];
        }
      }
    }

    commitMeshSplit(target, assign, 'Region');
  };

  const handleRecolorSelectedPart = (hex: string) => {
    if (selectedPartIdx === null) return;
    const m = meshesRef.current[selectedPartIdx];
    const info = m ? texMapRef.current.get(m) : null;
    if (!m || !info) return;
    pushUndoSnapshot();
    info.ctx.fillStyle = hex;
    info.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    info.texture.needsUpdate = true;
    setPartsVersion((v) => v + 1);
  };

  const handleTogglePartVisibility = (idx: number) => {
    if (!bundle) return;
    const m = meshesRef.current[idx];
    if (!m) return;
    pushUndoSnapshot();
    m.visible = !m.visible;
    const measured = recenterAndMeasureActiveBounds(bundle.group);
    setBundle({
      group: bundle.group,
      dims: { width: measured.width, depth: measured.depth, height: measured.height },
      triCount: measured.triCount,
    });
    setPartsVersion((v) => v + 1);
  };

  const handleNudgeSelectedPart = (dx: number, dy: number, dz: number) => {
    if (!bundle || selectedPartIdx === null) return;
    const m = meshesRef.current[selectedPartIdx];
    if (!m) return;
    pushUndoSnapshot();
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(i, pos.getX(i) + dx, pos.getY(i) + dy, pos.getZ(i) + dz);
    }
    pos.needsUpdate = true;
    m.geometry.computeBoundingBox();
    m.geometry.computeBoundingSphere();
    const measured = recenterAndMeasureActiveBounds(bundle.group);
    setBundle({
      group: bundle.group,
      dims: { width: measured.width, depth: measured.depth, height: measured.height },
      triCount: measured.triCount,
    });
    setPartsVersion((v) => v + 1);
  };

  const handleDeleteSelectedPart = () => {
    if (!bundle || selectedPartIdx === null || meshesRef.current.length <= 1) return;
    const m = meshesRef.current[selectedPartIdx];
    if (!m) return;
    pushUndoSnapshot();
    bundle.group.remove(m);
    m.geometry.dispose();
    texMapRef.current.delete(m);
    meshesRef.current = meshesRef.current.filter((_, i) => i !== selectedPartIdx);
    setSelectedPartIdx(meshesRef.current.length > 0 ? Math.min(selectedPartIdx, meshesRef.current.length - 1) : null);
    const measured = recenterAndMeasureActiveBounds(bundle.group);
    setBundle({
      group: bundle.group,
      dims: { width: measured.width, depth: measured.depth, height: measured.height },
      triCount: measured.triCount,
    });
    setPartsVersion((v) => v + 1);
  };

  // APPLY 3D CROP: Physically removes cropped triangles & shrinks active real-world W×D×H box so remaining model NEVER stretches!
  const handleApplyCrop = () => {
    if (!bundle) return;
    const { width: w, height: h, depth: d } = bundle.dims;
    const x0 = -w / 2 + crop.minX * w;
    const x1 = -w / 2 + crop.maxX * w;
    const y0 = crop.minY * h;
    const y1 = crop.maxY * h;
    const z0 = -d / 2 + crop.minZ * d;
    const z1 = -d / 2 + crop.maxZ * d;

    pushUndoSnapshot();

    for (const mesh of meshesRef.current) {
      const oldGeo = mesh.geometry;
      const cropped = filterGeometryTriangles(oldGeo, (_v0, _v1, _v2, c) => {
        return c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1 && c.z >= z0 && c.z <= z1;
      });
      if (cropped.attributes.position.count >= 3) {
        oldGeo.dispose();
        mesh.geometry = cropped;
      } else {
        cropped.dispose();
      }
    }

    // Measure the TIGHT remaining active space in real meters (NO stretching!)
    const measured = recenterAndMeasureActiveBounds(bundle.group);
    setBundle({
      group: bundle.group,
      dims: { width: measured.width, depth: measured.depth, height: measured.height },
      triCount: measured.triCount,
    });
    setCrop({ minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 });
  };

  // Clean small floating debris islands (triangles far outside main body or isolated tiny clusters)
  const handleCleanDebris = () => {
    if (!bundle) return;
    pushUndoSnapshot();
    // Quantize vertices to a 1.5cm grid and find connected triangle components via Union-Find
    for (const mesh of meshesRef.current) {
      const pos = mesh.geometry.attributes.position;
      const triCount = Math.floor(pos.count / 3);
      if (triCount < 20) continue;

      const parent = new Int32Array(triCount);
      for (let i = 0; i < triCount; i++) parent[i] = i;
      const find = (a: number): number => {
        while (parent[a] !== a) {
          parent[a] = parent[parent[a]];
          a = parent[a];
        }
        return a;
      };
      const union = (a: number, b: number) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[ra] = rb;
      };

      const cellMap = new Map<string, number>();
      const cellSz = 0.018;
      for (let t = 0; t < triCount; t++) {
        for (let k = 0; k < 3; k++) {
          const vi = t * 3 + k;
          const key = `${Math.round(pos.getX(vi) / cellSz)},${Math.round(pos.getY(vi) / cellSz)},${Math.round(pos.getZ(vi) / cellSz)}`;
          const prev = cellMap.get(key);
          if (prev !== undefined) union(t, prev);
          else cellMap.set(key, t);
        }
      }

      const compCounts = new Map<number, number>();
      for (let t = 0; t < triCount; t++) {
        const r = find(t);
        compCounts.set(r, (compCounts.get(r) || 0) + 1);
      }
      const threshold = Math.max(12, Math.floor(triCount * 0.03));

      let triIdx = 0;
      const oldGeo = mesh.geometry;
      const cleaned = filterGeometryTriangles(oldGeo, () => {
        const keep = (compCounts.get(find(triIdx)) || 0) >= threshold;
        triIdx++;
        return keep;
      });
      if (cleaned.attributes.position.count >= 3) {
        oldGeo.dispose();
        mesh.geometry = cleaned;
      } else {
        cleaned.dispose();
      }
    }

    const measured = recenterAndMeasureActiveBounds(bundle.group);
    setBundle({
      group: bundle.group,
      dims: { width: measured.width, depth: measured.depth, height: measured.height },
      triCount: measured.triCount,
    });
  };

  // Rotate 90 degrees around Y (bakes directly into vertices & swaps W/D!)
  const handleRotate90 = () => {
    if (!bundle) return;
    pushUndoSnapshot();
    const mat = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    for (const mesh of meshesRef.current) {
      mesh.geometry.applyMatrix4(mat);
      mesh.geometry.computeVertexNormals();
    }
    const measured = recenterAndMeasureActiveBounds(bundle.group);
    setBundle({
      group: bundle.group,
      dims: { width: measured.width, depth: measured.depth, height: measured.height },
      triCount: measured.triCount,
    });
  };

  // Fill entire mesh with current paint color
  const handleFillWholeMesh = () => {
    if (!bundle) return;
    pushUndoSnapshot();
    for (const mesh of meshesRef.current) {
      const info = texMapRef.current.get(mesh);
      if (!info) continue;
      info.ctx.fillStyle = paintColor;
      info.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      info.texture.needsUpdate = true;
    }
  };

  const applyEraseAtPoint = (pt: THREE.Vector3) => {
    if (!bundle) return;
    const rSq = brushRadius * brushRadius;
    let changed = false;
    for (const mesh of meshesRef.current) {
      const oldGeo = mesh.geometry;
      const next = filterGeometryTriangles(oldGeo, (_v0, _v1, _v2, c) => {
        return c.distanceToSquared(pt) > rSq;
      });
      if (next.attributes.position.count !== oldGeo.attributes.position.count && next.attributes.position.count >= 3) {
        oldGeo.dispose();
        mesh.geometry = next;
        changed = true;
      } else {
        next.dispose();
      }
    }
    if (changed) {
      const measured = recenterAndMeasureActiveBounds(bundle.group);
      setBundle({
        group: bundle.group,
        dims: { width: measured.width, depth: measured.depth, height: measured.height },
        triCount: measured.triCount,
      });
    }
  };

  const handleMeshPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (tool === 'orbit' || tool === 'crop' || !bundle) return;
    e.stopPropagation();

    const hitMesh = e.object as THREE.Mesh;
    if (tool === 'parts') {
      const idx = meshesRef.current.indexOf(hitMesh);
      if (idx >= 0) {
        setSelectedPartIdx(idx);
      }
      return;
    }

    setIsPointerDown(true);
    pushUndoSnapshot();

    if (tool === 'erase') {
      applyEraseAtPoint(e.point.clone());
    } else if (tool === 'bucket' && e.uv) {
      const info = texMapRef.current.get(hitMesh);
      if (info) floodFillTextureCanvas(info, e.uv, paintColor, bucketTolerance);
    } else if (tool === 'brush') {
      const info = texMapRef.current.get(hitMesh);
      if (info) paintBrushOnMesh(hitMesh, info, e.point.clone(), brushRadius, paintColor);
    }
  };

  const handleMeshPointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (tool === 'orbit' || tool === 'crop' || tool === 'parts' || !bundle) return;
    e.stopPropagation();
    setHoverPoint(e.point.clone());
    if (!isPointerDown) return;

    const hitMesh = e.object as THREE.Mesh;
    if (tool === 'erase') {
      applyEraseAtPoint(e.point.clone());
    } else if (tool === 'brush') {
      const info = texMapRef.current.get(hitMesh);
      if (info) paintBrushOnMesh(hitMesh, info, e.point.clone(), brushRadius, paintColor);
    }
  };

  const handleSaveEditedGlb = async () => {
    if (!bundle) return;
    setSaving(true);
    try {
      // Remove hidden parts cleanly before exporting binary .GLB
      const exportGroup = new THREE.Group();
      meshesRef.current.forEach((m) => {
        if (m.visible) exportGroup.add(m.clone(true));
      });
      const finalMeasured = recenterAndMeasureActiveBounds(exportGroup);

      const exporter = new GLTFExporter();
      const glbArrayBuffer = (await exporter.parseAsync(exportGroup, {
        binary: true,
      })) as ArrayBuffer;

      // Convert ArrayBuffer -> base64 cleanly in chunks
      const bytes = new Uint8Array(glbArrayBuffer);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const base64 = btoa(binary);

      let savedUrl: string | undefined;
      try {
        const up = await apiUploadGlb(base64);
        if (up.ok && up.modelUrl && !up.useBrowserStorage) {
          savedUrl = up.modelUrl;
        }
      } catch {
        // Fall back to persistent browser IndexedDB storage (e.g. stateless Vercel or large edited mesh)
      }

      if (!savedUrl) {
        const id = `edited_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        savedUrl = await saveGlbToBrowser(id, glbArrayBuffer);
      }

      onSave({
        modelUrl: savedUrl,
        dimensions: {
          width: finalMeasured.width,
          depth: finalMeasured.depth,
          height: finalMeasured.height,
        },
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to export .GLB');
    } finally {
      setSaving(false);
    }
  };

  // Preview crop box dimensions in real-world meters
  const cropPreviewW = bundle ? bundle.dims.width * Math.max(0.02, crop.maxX - crop.minX) : 0;
  const cropPreviewH = bundle ? bundle.dims.height * Math.max(0.02, crop.maxY - crop.minY) : 0;
  const cropPreviewD = bundle ? bundle.dims.depth * Math.max(0.02, crop.maxZ - crop.minZ) : 0;
  const cropCenterX = bundle ? -bundle.dims.width / 2 + ((crop.minX + crop.maxX) / 2) * bundle.dims.width : 0;
  const cropCenterY = bundle ? ((crop.minY + crop.maxY) / 2) * bundle.dims.height : 0;
  const cropCenterZ = bundle ? -bundle.dims.depth / 2 + ((crop.minZ + crop.maxZ) / 2) * bundle.dims.depth : 0;
  const isCropDirty =
    crop.minX > 0.001 ||
    crop.maxX < 0.999 ||
    crop.minY > 0.001 ||
    crop.maxY < 0.999 ||
    crop.minZ > 0.001 ||
    crop.maxZ < 0.999;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-md p-2 sm:p-4"
      onPointerUp={() => setIsPointerDown(false)}
    >
      <div className="w-full max-w-6xl h-[94dvh] sm:h-[90dvh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#101219] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-600 flex items-center justify-center text-white shrink-0">
              <Crop className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                3D .GLB Mesh Studio
              </h2>
              <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Crop, erase artifacts & paint — active bounding box shrinks tightly so remaining parts never stretch
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              disabled={undoCount === 0}
              onClick={handleUndo}
              className="px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 text-xs font-medium flex items-center gap-1.5"
            >
              <Undo2 className="w-3.5 h-3.5" /> Undo ({undoCount})
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Workspace (Stacked on mobile/tablet with 3D viewport on top, side-by-side on lg+) */}
        <div className="flex-1 flex flex-col-reverse lg:flex-row min-h-0">
          {/* Left/Bottom Tools Panel */}
          <div className="w-full lg:w-80 flex-1 lg:flex-none border-t lg:border-t-0 lg:border-r border-slate-200 dark:border-white/10 p-3.5 sm:p-4 overflow-y-auto flex flex-col gap-3.5 sm:gap-4 shrink-0">
            {/* Tool Switcher */}
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Editing Tool
              </div>
              <div className="grid grid-cols-6 gap-1">
                {(
                  [
                    { id: 'orbit', label: 'Orbit', icon: <MousePointer className="w-3.5 h-3.5" /> },
                    { id: 'parts', label: 'Parts', icon: <Layers className="w-3.5 h-3.5" /> },
                    { id: 'crop', label: 'Crop', icon: <Crop className="w-3.5 h-3.5" /> },
                    { id: 'erase', label: 'Erase', icon: <Eraser className="w-3.5 h-3.5" /> },
                    { id: 'bucket', label: 'Bucket', icon: <PaintBucket className="w-3.5 h-3.5" /> },
                    { id: 'brush', label: 'Brush', icon: <Paintbrush className="w-3.5 h-3.5" /> },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTool(t.id);
                      setHoverPoint(null);
                    }}
                    className={`py-2 px-1 rounded-xl flex flex-col items-center gap-1 text-[10px] font-semibold border transition ${
                      tool === t.id
                        ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                        : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                    }`}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Active Real-World Size Readout */}
            {bundle && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Active Model Footprint (True Scale)
                </div>
                <div className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-300">
                  {formatLength(bundle.dims.width, unit)} W × {formatLength(bundle.dims.depth, unit)} D ×{' '}
                  {formatLength(bundle.dims.height, unit)} H
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  {bundle.triCount.toLocaleString()} triangles
                </div>
              </div>
            )}

            {/* DISTINCT OBJECT PARTS SELECTOR & SPLITTER */}
            {tool === 'parts' && bundle && (
              <div
                key={partsVersion}
                className="p-3.5 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.05] flex flex-col gap-3"
              >
                <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-200 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" /> Distinct Model Parts ({meshesRef.current.length})
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Click any part in 3D or below to select it. Split fused scans into separate islands or color regions to edit each part independently!
                </p>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={handleSplitDisconnectedParts}
                    className="py-1.5 px-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 text-[10.5px] font-semibold flex items-center justify-center gap-1 transition"
                  >
                    <Scissors className="w-3 h-3" /> Split Islands
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSplitByColorRegions(4)}
                    className="py-1.5 px-2 rounded-lg border border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-300 text-[10.5px] font-semibold flex items-center justify-center gap-1 transition"
                  >
                    <Sparkles className="w-3 h-3" /> Split by Color
                  </button>
                </div>

                {/* Selectable Parts List */}
                <div className="flex flex-col gap-1 max-h-36 overflow-y-auto pr-0.5">
                  {meshesRef.current.map((m, idx) => {
                    const isSel = selectedPartIdx === idx;
                    const tris = Math.floor((m.geometry.attributes.position?.count || 0) / 3);
                    return (
                      <div
                        key={idx}
                        onClick={() => setSelectedPartIdx(idx)}
                        className={`px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer text-xs transition ${
                          isSel
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'bg-white/70 dark:bg-white/[0.04] hover:bg-indigo-500/15 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium truncate">{m.name || `Part ${idx + 1}`}</div>
                          <div className={`text-[9.5px] font-mono ${isSel ? 'text-indigo-200' : 'text-slate-400'}`}>
                            {tris.toLocaleString()} tris
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTogglePartVisibility(idx);
                          }}
                          title={m.visible ? 'Hide part' : 'Show part'}
                          className={`p-1 rounded-md ${
                            isSel ? 'hover:bg-white/20 text-white' : 'hover:bg-black/10 dark:hover:bg-white/10 text-slate-400'
                          }`}
                        >
                          {m.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Selected Part Actions */}
                {selectedPartIdx !== null && meshesRef.current[selectedPartIdx] && (
                  <div className="pt-2 border-t border-indigo-500/20 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        Paint Selected Part
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={paintColor}
                          onChange={(e) => setPaintColor(e.target.value)}
                          className="w-6 h-6 rounded border border-slate-300 dark:border-white/20"
                        />
                        <button
                          type="button"
                          onClick={() => handleRecolorSelectedPart(paintColor)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold transition"
                        >
                          Apply
                        </button>
                      </div>
                    </div>

                    {activePalette && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {activePalette.colors.map((c, ci) => (
                          <button
                            key={ci}
                            type="button"
                            title={`Paint part ${c.name}`}
                            onClick={() => {
                              setPaintColor(c.hex);
                              handleRecolorSelectedPart(c.hex);
                            }}
                            className="w-5 h-5 rounded-md border border-black/20 dark:border-white/20 hover:scale-110 transition"
                            style={{ backgroundColor: c.hex }}
                          />
                        ))}
                      </div>
                    )}

                    {/* Fine Position Nudge */}
                    <div>
                      <div className="text-[10px] text-slate-400 mb-1">Nudge Selected Part (±3cm)</div>
                      <div className="grid grid-cols-6 gap-1 text-[10px] font-mono">
                        <button type="button" onClick={() => handleNudgeSelectedPart(-0.03, 0, 0)} className="py-1 rounded border border-slate-200 dark:border-white/10 hover:bg-indigo-500/15">-X</button>
                        <button type="button" onClick={() => handleNudgeSelectedPart(0.03, 0, 0)} className="py-1 rounded border border-slate-200 dark:border-white/10 hover:bg-indigo-500/15">+X</button>
                        <button type="button" onClick={() => handleNudgeSelectedPart(0, -0.03, 0)} className="py-1 rounded border border-slate-200 dark:border-white/10 hover:bg-indigo-500/15">-Y</button>
                        <button type="button" onClick={() => handleNudgeSelectedPart(0, 0.03, 0)} className="py-1 rounded border border-slate-200 dark:border-white/10 hover:bg-indigo-500/15">+Y</button>
                        <button type="button" onClick={() => handleNudgeSelectedPart(0, 0, -0.03)} className="py-1 rounded border border-slate-200 dark:border-white/10 hover:bg-indigo-500/15">-Z</button>
                        <button type="button" onClick={() => handleNudgeSelectedPart(0, 0, 0.03)} className="py-1 rounded border border-slate-200 dark:border-white/10 hover:bg-indigo-500/15">+Z</button>
                      </div>
                    </div>

                    {meshesRef.current.length > 1 && (
                      <button
                        type="button"
                        onClick={handleDeleteSelectedPart}
                        className="w-full py-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete Selected Part & Update Box
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* CROP CONTROLS */}
            {tool === 'crop' && bundle && (
              <div className="p-3.5 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.05] flex flex-col gap-3">
                <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-200">
                  Slice / Crop Bounding Planes
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Trim off extra bases, floor shadows, or messy sections. The model's sizing box shrinks tightly to keep proportions exact.
                </p>

                {(
                  [
                    { label: 'Bottom Cut (Y Min)', key: 'minY', min: 0, max: crop.maxY - 0.04 },
                    { label: 'Top Cut (Y Max)', key: 'maxY', min: crop.minY + 0.04, max: 1 },
                    { label: 'Left Cut (X Min)', key: 'minX', min: 0, max: crop.maxX - 0.04 },
                    { label: 'Right Cut (X Max)', key: 'maxX', min: crop.minX + 0.04, max: 1 },
                    { label: 'Back Cut (Z Min)', key: 'minZ', min: 0, max: crop.maxZ - 0.04 },
                    { label: 'Front Cut (Z Max)', key: 'maxZ', min: crop.minZ + 0.04, max: 1 },
                  ] as const
                ).map((sl) => (
                  <div key={sl.key}>
                    <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      <span>{sl.label}</span>
                      <span className="font-mono">{Math.round(crop[sl.key] * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={crop[sl.key]}
                      onChange={(e) => {
                        const v = Math.max(sl.min, Math.min(sl.max, parseFloat(e.target.value)));
                        setCrop((prev) => ({ ...prev, [sl.key]: v }));
                      }}
                      className="w-full accent-indigo-500"
                    />
                  </div>
                ))}

                {isCropDirty && (
                  <div className="text-[11px] font-mono text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 px-2.5 py-1.5 rounded-lg">
                    New active box: {formatLength(cropPreviewW, unit)} × {formatLength(cropPreviewD, unit)} ×{' '}
                    {formatLength(cropPreviewH, unit)}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!isCropDirty}
                    onClick={() => setCrop({ minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 })}
                    className="py-1.5 rounded-lg border border-slate-200 dark:border-white/15 text-xs disabled:opacity-40"
                  >
                    Reset Box
                  </button>
                  <button
                    type="button"
                    disabled={!isCropDirty}
                    onClick={handleApplyCrop}
                    className="py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold transition"
                  >
                    Apply Crop
                  </button>
                </div>
              </div>
            )}

            {/* ERASER BRUSH CONTROLS */}
            {tool === 'erase' && (
              <div className="p-3.5 rounded-xl border border-rose-500/25 bg-rose-500/[0.06] flex flex-col gap-3">
                <div className="text-xs font-semibold text-rose-600 dark:text-rose-300">
                  3D Mesh Eraser Brush
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Click or drag directly on stray artifacts or unwanted bumps on the 3D mesh to delete those triangles. Bounding box auto-updates!
                </p>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                    <span>Eraser Radius</span>
                    <span className="font-mono">{Math.round(brushRadius * 100)} cm</span>
                  </div>
                  <input
                    type="range"
                    min={0.02}
                    max={0.28}
                    step={0.01}
                    value={brushRadius}
                    onChange={(e) => setBrushRadius(parseFloat(e.target.value))}
                    className="w-full accent-rose-500"
                  />
                </div>
              </div>
            )}

            {/* PAINT BUCKET & BRUSH CONTROLS */}
            {(tool === 'bucket' || tool === 'brush') && (
              <div className="p-3.5 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.05] flex flex-col gap-3">
                <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-200">
                  {tool === 'bucket' ? 'Paint Bucket (Flood-Fill Region)' : '3D Surface Paint Brush'}
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-600 dark:text-slate-300">Paint Color</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-slate-400">{paintColor.toUpperCase()}</span>
                    <input
                      type="color"
                      value={paintColor}
                      onChange={(e) => setPaintColor(e.target.value)}
                      className="w-8 h-8 rounded-lg border border-slate-300 dark:border-white/20"
                    />
                  </div>
                </div>

                {/* Quick Palette Swatches */}
                {activePalette && (
                  <div>
                    <div className="text-[10px] text-slate-400 mb-1">Room Palette Swatches:</div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {activePalette.colors.map((c, i) => (
                        <button
                          key={i}
                          type="button"
                          title={c.name}
                          onClick={() => setPaintColor(c.hex)}
                          className={`w-6 h-6 rounded-md border transition ${
                            paintColor.toLowerCase() === c.hex.toLowerCase()
                              ? 'ring-2 ring-indigo-500 scale-110'
                              : 'border-black/20 dark:border-white/20'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {tool === 'bucket' ? (
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                      <span>Fill Color Tolerance</span>
                      <span className="font-mono">{bucketTolerance}</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={120}
                      step={2}
                      value={bucketTolerance}
                      onChange={(e) => setBucketTolerance(parseInt(e.target.value, 10))}
                      className="w-full accent-indigo-500"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Click any surface on the 3D model to flood-fill matching colored areas.
                    </p>
                  </div>
                ) : (
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                      <span>Brush Radius</span>
                      <span className="font-mono">{Math.round(brushRadius * 100)} cm</span>
                    </div>
                    <input
                      type="range"
                      min={0.02}
                      max={0.25}
                      step={0.01}
                      value={brushRadius}
                      onChange={(e) => setBrushRadius(parseFloat(e.target.value))}
                      className="w-full accent-indigo-500"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleFillWholeMesh}
                  className="w-full py-1.5 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-indigo-500/15 text-xs font-medium transition"
                >
                  Coat Entire Mesh with {paintColor.toUpperCase()}
                </button>
              </div>
            )}

            {/* Quick Mesh Cleanup & Orientation */}
            <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-200 dark:border-white/10">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Cleanup & Orientation
              </div>
              <button
                type="button"
                onClick={handleCleanDebris}
                className="w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-medium flex items-center justify-center gap-1.5 transition"
              >
                <Trash2 className="w-3.5 h-3.5 text-amber-400" /> Auto-Remove Floating Debris
              </button>
              <button
                type="button"
                onClick={handleRotate90}
                className="w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-medium flex items-center justify-center gap-1.5 transition"
              >
                <RotateCw className="w-3.5 h-3.5 text-indigo-400" /> Rotate Front 90°
              </button>
            </div>
          </div>

          {/* Right/Top 3D Interactive Editor Viewport */}
          <div className="h-[38dvh] sm:h-[44dvh] lg:h-auto lg:flex-1 shrink-0 relative bg-gradient-to-b from-slate-200 to-slate-300 dark:from-[#151824] dark:to-[#0a0c12]">
            {loading ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                <span>Loading .GLB mesh into 3D editor...</span>
              </div>
            ) : loadError ? (
              <div className="w-full h-full flex items-center justify-center text-rose-500 text-xs p-6">
                {loadError}
              </div>
            ) : (
              bundle && (
                <Canvas shadows camera={{ position: [1.6, 1.15, 1.85], fov: 42 }}>
                  <ambientLight intensity={0.9} />
                  <hemisphereLight args={['#ffffff', '#44403c', 0.65]} />
                  <directionalLight position={[4, 6, 4]} intensity={1.2} castShadow />
                  <directionalLight position={[-4, 3, -3]} intensity={0.5} />

                  <Grid
                    position={[0, -0.002, 0]}
                    args={[6, 6]}
                    cellSize={0.25}
                    sectionSize={1}
                    cellColor="#334155"
                    sectionColor="#475569"
                    fadeDistance={8}
                  />

                  <primitive
                    object={bundle.group}
                    onPointerDown={handleMeshPointerDown}
                    onPointerMove={handleMeshPointerMove}
                    onPointerOut={() => setHoverPoint(null)}
                  />

                  {/* Live Active Bounding Wireframe */}
                  <mesh position={[0, bundle.dims.height / 2, 0]}>
                    <boxGeometry args={[bundle.dims.width, bundle.dims.height, bundle.dims.depth]} />
                    <meshBasicMaterial color="#64748b" wireframe transparent opacity={0.28} />
                  </mesh>

                  {/* Selected Distinct Part Highlight Wireframe */}
                  {tool === 'parts' &&
                    selectedPartIdx !== null &&
                    meshesRef.current[selectedPartIdx] &&
                    meshesRef.current[selectedPartIdx].visible &&
                    (() => {
                      const m = meshesRef.current[selectedPartIdx];
                      m.geometry.computeBoundingBox();
                      const bb = m.geometry.boundingBox;
                      if (!bb || bb.isEmpty()) return null;
                      const sz = new THREE.Vector3();
                      const ct = new THREE.Vector3();
                      bb.getSize(sz);
                      bb.getCenter(ct);
                      return (
                        <mesh position={[ct.x, ct.y, ct.z]}>
                          <boxGeometry
                            args={[
                              Math.max(0.02, sz.x + 0.02),
                              Math.max(0.02, sz.y + 0.02),
                              Math.max(0.02, sz.z + 0.02),
                            ]}
                          />
                          <meshBasicMaterial color="#38bdf8" wireframe />
                        </mesh>
                      );
                    })()}

                  {/* Live 3D Crop Selection Box */}
                  {tool === 'crop' && isCropDirty && (
                    <mesh position={[cropCenterX, cropCenterY, cropCenterZ]}>
                      <boxGeometry args={[cropPreviewW, cropPreviewH, cropPreviewD]} />
                      <meshStandardMaterial
                        color="#6366f1"
                        transparent
                        opacity={0.18}
                        depthWrite={false}
                      />
                    </mesh>
                  )}
                  {tool === 'crop' && isCropDirty && (
                    <mesh position={[cropCenterX, cropCenterY, cropCenterZ]}>
                      <boxGeometry args={[cropPreviewW, cropPreviewH, cropPreviewD]} />
                      <meshBasicMaterial color="#818cf8" wireframe />
                    </mesh>
                  )}

                  {/* 3D Brush / Eraser Cursor Sphere */}
                  {(tool === 'erase' || tool === 'brush') && hoverPoint && (
                    <mesh position={hoverPoint}>
                      <sphereGeometry args={[brushRadius, 20, 16]} />
                      <meshBasicMaterial
                        color={tool === 'erase' ? '#f43f5e' : paintColor}
                        wireframe
                        transparent
                        opacity={0.75}
                      />
                    </mesh>
                  )}

                  <ContactShadows position={[0, 0.001, 0]} opacity={0.35} scale={5} blur={2} />

                  <OrbitControls
                    makeDefault
                    enabled={tool === 'orbit' || tool === 'crop' || tool === 'parts' || !isPointerDown}
                    target={[0, bundle.dims.height * 0.45, 0]}
                  />
                </Canvas>
              )
            )}

            <div className="absolute top-2.5 left-2.5 right-2.5 sm:right-auto px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl bg-black/60 backdrop-blur-md text-[10px] sm:text-[11px] text-white truncate">
              {tool === 'parts' && 'Click any part in 3D to select it, or use Split Islands / Split by Color'}
              {tool === 'crop' && 'Adjust crop sliders, then click Apply Crop'}
              {tool === 'erase' && 'Click or drag on unwanted parts of the mesh to erase triangles'}
              {tool === 'bucket' && 'Click any area on the 3D mesh to flood-fill with selected paint color'}
              {tool === 'brush' && 'Click or drag across the 3D surface to paint directly'}
              {tool === 'orbit' && 'Drag to inspect · Scroll to zoom · Right-drag to pan'}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-3.5 sm:px-5 py-3 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0c0e14] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="hidden md:flex text-xs text-slate-500 items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            Saving exports a real binary `.GLB` with updated tight active dimensions.
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 sm:px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!bundle || saving}
              onClick={handleSaveEditedGlb}
              className="px-4 sm:px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold shadow-lg shadow-emerald-600/25 flex items-center gap-1.5 transition"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Exporting .GLB...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span className="hidden sm:inline">Save Edited .GLB & Update Box</span>
                  <span className="sm:hidden">Save .GLB</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
