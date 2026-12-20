import type { RoomItem } from '../../shared/types';

export interface EditablePartDef {
  key: string;
  label: string;
  defaultColor: (item: RoomItem) => string;
}

export function getEditablePartsForItem(item: RoomItem): EditablePartDef[] {
  if (item.kind === 'door') {
    if (item.subtype === 'sliding_door') {
      return [
        { key: 'trim', label: 'Outer Frame / Trim', defaultColor: (i) => i.secondaryColor || '#23262e' },
        { key: 'panel', label: 'Door Stiles & Rails', defaultColor: (i) => i.color || '#2c303a' },
        { key: 'hardware', label: 'Handles & Track', defaultColor: () => '#c9a55b' },
        { key: 'glass', label: 'Glass Tint', defaultColor: () => '#d8eeff' },
      ];
    }
    return [
      { key: 'panel', label: 'Door Leaf / Panel', defaultColor: (i) => i.color || '#ded6cb' },
      { key: 'trim', label: 'Casing & Jamb Trim', defaultColor: (i) => i.secondaryColor || '#f2efe9' },
      { key: 'hardware', label: 'Knob / Lever & Hinges', defaultColor: () => '#c9a55b' },
      ...(item.subtype === 'double_door'
        ? [{ key: 'glass', label: 'Glass Panes', defaultColor: () => '#dceeff' }]
        : []),
    ];
  }

  if (item.kind === 'window') {
    return [
      { key: 'trim', label: 'Outer Casing Trim', defaultColor: (i) => i.secondaryColor || '#f2efe9' },
      { key: 'frame', label: 'Sash & Mullions', defaultColor: (i) => i.color || '#22262e' },
      { key: 'sill', label: 'Window Sill & Apron', defaultColor: () => '#ede9e1' },
      { key: 'hardware', label: 'Latch Hardware', defaultColor: () => '#c9a55b' },
      { key: 'glass', label: 'Glass Tint', defaultColor: () => '#d6ecff' },
    ];
  }

  if (item.kind === 'tv') {
    return [
      { key: 'bezel', label: 'TV Frame / Bezel', defaultColor: (i) => i.color || '#14161b' },
      { key: 'stand', label: 'Stand / Wall Mount', defaultColor: (i) => i.secondaryColor || '#262a33' },
    ];
  }

  if (item.kind === 'essential') {
    if (item.subtype === 'mirror') {
      return [{ key: 'frame', label: 'Mirror Frame', defaultColor: (i) => i.color || '#c29e5e' }];
    }
    if (item.subtype === 'wall_art') {
      return [
        { key: 'frame', label: 'Gallery Frame', defaultColor: (i) => i.secondaryColor || '#2d2621' },
        { key: 'accent', label: 'Artwork Color', defaultColor: (i) => i.color || '#a45d41' },
        { key: 'mat', label: 'Matte Board', defaultColor: () => '#f5f0e8' },
      ];
    }
    if (item.subtype === 'rug') {
      return [
        { key: 'primary', label: 'Main Weave', defaultColor: (i) => i.color || '#d5cdc0' },
        { key: 'border', label: 'Inner Pattern', defaultColor: (i) => i.secondaryColor || '#b8ae9e' },
      ];
    }
    if (item.subtype === 'ceiling_light') {
      return [
        { key: 'housing', label: 'Fixture Housing', defaultColor: (i) => i.color || '#23262e' },
        { key: 'diffuser', label: 'Diffuser Glow', defaultColor: () => '#fff6e0' },
      ];
    }
  }

  return [];
}

export function getPartColor(item: RoomItem, key: string, fallback: string): string {
  return item.partColors?.[key] || fallback;
}
