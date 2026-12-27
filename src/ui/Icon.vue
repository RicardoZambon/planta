<script setup lang="ts">
/** Line drawings on a 24 x 24 grid. */
const PATHS: Record<string, string> = {
  select: 'M6 3l12 9-5.5 1 3 6-2.6 1.3-3-6L6 18z',
  room: 'M4 4h16v16H4zM4 12h7M14 12h6M12 4v4M12 12v8',
  wall: 'M3 9h18v6H3zM8 9v6M14 9v6',
  opening: 'M5 21V3h11v18M3 21h18M16 6l4 2v13M13 12v1',
  furniture: 'M5 3h14v16H5zM12 3v16M10 10v2M14 10v2M7 19v2M17 19v2',
  point: 'M5 4h14v16H5zM9 10v3M15 10v3M12 15v1',
  route: 'M4 20v-7h8V6h8M4 20h.01M20 6h.01',
  measure: 'M3 8h18v8H3zM7 8v4M11 8v3M15 8v4M19 8v3',
  plan: 'M3 4h18v16H3zM3 13h8M11 4v5M15 20v-9h6',
  space: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12L4 7.5M12 12v9',
  drill: 'M3 6h11v6H3zM14 8h3v2h-3M17 9h5M6 12l-1 7h4l1-7',
  things: 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M10.5 6.7h3M10.5 12h3M10.5 17.3h3',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-4', redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 000 10h4',
  layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5', search: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L21 21',
  close: 'M5 5l14 14M19 5L5 19', plus: 'M12 4v16M4 12h16', minus: 'M4 12h16', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  eye: 'M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z', eyeoff: 'M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7zM4 20L20 4',
  home: 'M3 11l9-7 9 7M6 9v11h12V9M10 20v-6h4v6', down: 'M5 9l7 7 7-7', up: 'M5 15l7-7 7 7', right: 'M9 5l7 7-7 7', left: 'M15 5l-7 7 7 7', back: 'M10 5l-7 7 7 7M3 12h18',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 9.5a4 4 0 100 8 4 4 0 000-8z', image: 'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 5M15 8h.01',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', walk: 'M13 3.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM12 9l-2 6 3 2 1 5M10 15l-3 6M12 9l4 3M11 9l-4 3v3',
  lend: 'M3 13h5l4 3h5l4-4M3 20h7l9-3M12 4v8M9 9l3 3 3-3', copy: 'M8 8h12v12H8zM4 16V4h12', help: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 115 0c0 2-2.5 2-2.5 4M12 17h.01',
  rotate: 'M20 12a8 8 0 11-3-6.2M20 3v4h-4', more: 'M5 12h.01M12 12h.01M19 12h.01', turn: 'M4 8h13l-3-3M20 16H7l3 3', check: 'M4 12l6 6L20 6', care: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M9 15l2 2 4-4',
}
defineProps<{ name: string; size?: number }>()
</script>
<template>
  <svg :width="size ?? 20" :height="size ?? 20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex: none; display: block"><path :d="PATHS[name]" /></svg>
</template>
