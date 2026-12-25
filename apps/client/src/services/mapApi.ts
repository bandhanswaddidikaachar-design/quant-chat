import { imRequest } from '@/utils/ImRequestUtils'
import { useI18nGlobal } from '@/services/i18n'
import { ImUrlEnum } from '@/enums'

type TransformedCoordinate = {
  lat: number
  lng: number
}

type AddressComponent = {
  province: string
  city: string
  district: string
  street: string
  street_number: string
}

type ReverseGeocodeResult = {
  address: string
  formatted_addresses: {
    recommend: string
    rough: string
  }
  address_component: AddressComponent
  ad_info: {
    nation_code: string
    adcode: string
    city_code: string
  }
}
// 使用后端代理，不再需要 JSONP

export const transformCoordinates = async (lat: number, lng: number): Promise<TransformedCoordinate> => {
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error(useI18nGlobal().t('logic2-hooks.mapApi.invalidCoords'))
  }
  return { lat, lng }
}

// 逆地理编码（获取地址信息）
export const reverseGeocode = async (lat: number, lng: number): Promise<ReverseGeocodeResult | null> => {
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) throw new Error(useI18nGlobal().t('logic2-hooks.mapApi.invalidCoords'))
  try {
    const data = await imRequest<ReverseGeocodeResult>({
      url: ImUrlEnum.MAP_REVERSE_GEOCODE,
      params: { lat, lng }
    })
    return data
  } catch (_error) {
    return null
  }
}

export const getStaticMap = async (lat: number, lng: number, width = 600, height = 400, zoom = 18): Promise<string> => {
  const data = await imRequest<{ dataUrl: string }>({
    url: ImUrlEnum.MAP_STATIC,
    params: { lat, lng, width, height, zoom }
  })
  return data.dataUrl || ''
}
