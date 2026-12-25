<template>
  <div class="relative size-full flex-center flex-col gap-8px" :style="{ height: `${height}px` }">
    <p class="text-(14px [--text-color])">{{ location.latitude.toFixed(6) }}, {{ location.longitude.toFixed(6) }}</p>
    <a class="text-(12px #0f766e) cursor-pointer" @click="openMap">OpenStreetMap</a>
  </div>
</template>

<script setup lang="ts">
import { openUrl } from '@tauri-apps/plugin-opener'

type LocationData = {
  latitude: number
  longitude: number
  address?: string
  timestamp: number
}

type LocationMapProps = {
  location: LocationData
  apiKey: string
  zoom?: number
  height?: number
  draggable?: boolean
}

type LocationMapEmits = {
  'location-change': [location: { lat: number; lng: number }]
  'map-ready': []
  'map-error': [error: string]
}

const props = withDefaults(defineProps<LocationMapProps>(), {
  zoom: 15,
  height: 300,
  draggable: true
})

const emit = defineEmits<LocationMapEmits>()

const openMap = () => {
  const { latitude, longitude } = props.location
  openUrl(`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=${props.zoom}/${latitude}/${longitude}`)
}

onMounted(() => emit('map-ready'))
</script>
