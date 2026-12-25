/** Reports a phone OS so the router and components use the phone layout in every browser for now. */
export const type = () => 'android' as const
export const platform = type
export const version = () => ''
export const arch = () => 'web'
