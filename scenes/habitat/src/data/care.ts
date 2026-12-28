import { CLIMATE, LIGHT_PERCENT, SCHEDULE_HOURS, STONE_PLATFORM_HEIGHT, STONE_TOP_MAX, SUBSTRATE, TANK } from './build'
import { evaluateLook, formatClock, wrapHours } from '../render/timeOfDay'

export const CARE_TABS = ['Live', 'Setup', 'Crabs'] as const
export type CareTab = (typeof CARE_TABS)[number]

const { w, d, h } = TANK.outer
const inches = (cm: number) => (cm / 2.54).toFixed(1)
const wholeInches = (cm: number) => Math.round(cm / 2.54)
const range = (bounds: readonly [number, number]) => bounds.join('–')
const ratio = `${SUBSTRATE.sandParts}:${SUBSTRATE.cocoParts}`
const depth = `${wholeInches(SUBSTRATE.front)}–${wholeInches(SUBSTRATE.deep)} in`

export const LABELS = {
  salt: 'Salt water (marine salt)', fresh: 'Fresh water (dechlorinated)',
  arch: 'River stone arch', backdrop: 'Cork bark background', corkLedge: 'Cork ledge',
  hangingHut: 'Hanging coconut hut', platform: 'River stone platform', cork: 'Cork flat', log: 'Cork half-log', hut: 'Coconut hut',
  moss: 'Dried sphagnum', leaves: 'Leaf litter', shells: 'Spare shells',
  food: 'Abalone food dish', cuttlebone: 'Cuttlebone', mat: 'Heat mat (outside left glass)',
  thermostat: 'Thermostat', gauge: 'Thermo-hygrometer', mesh: 'Ventilation mesh',
  substrate: `Sand + coco ${ratio}, ${depth}`,
  colony: 'Purple pincher ×4', crab: 'Purple pincher', molt: 'Molting corner',
} as const

export const LIVE = {
  warm: 'Warm side', cool: 'Cool side', humidity: 'Humidity', light: 'Tank light',
  simulated: 'Simulated readings', on: `On ${LIGHT_PERCENT}%`, ramp: 'Ramping', off: 'Off',
  inRange: 'In range', outside: 'Outside target',
} as const

export function readClimate(hours: number) {
  const look = evaluateLook(hours)
  const day = look.room * 0.46 + look.tank / (LIGHT_PERCENT / 100) * 0.54
  const phase = (1 + Math.sin((wrapHours(hours) - 8) * Math.PI / 12)) / 2
  const between = (limits: readonly [number, number]) => limits[0] + phase * (limits[1] - limits[0])
  const warm = Math.round(CLIMATE.warmNight + (between(CLIMATE.warmDay) - CLIMATE.warmNight) * day)
  const cool = Math.round(between(CLIMATE.cool))
  const humidity = Math.round(between(CLIMATE.humidityNight) * (1 - day) + between(CLIMATE.humidityDay) * day)
  const light = look.tank === 0 ? LIVE.off : look.tank >= LIGHT_PERCENT / 100 ? LIVE.on : LIVE.ramp
  return { warm, cool, humidity, light }
}

type CareSection = { heading: string; text: string }
export const CARE = {
  Setup: [
    { heading: '90 cm rimless tank', text: `${inches(w)} × ${inches(d)} × ${inches(h)} in (${w} × ${d} × ${h} cm).` },
    { heading: 'Substrate', text: `The sand and coco-fiber bed is ${depth} deep in this model.` },
    { heading: 'Stone and lid', text: `The stone platform sits ${range(STONE_PLATFORM_HEIGHT)} cm above the floor, with rock tops at or below ${STONE_TOP_MAX} cm.` },
    { heading: 'Cork and hides', text: 'The scene has a cork-lined back wall, a ledge and two coconut huts.' },
    { heading: 'Simulated climate', text: `The readout uses example ranges of ${range(CLIMATE.temperature)} °F and ${range(CLIMATE.humidity)}% humidity.` },
    { heading: 'Light', text: `The modeled light is on from ${formatClock(SCHEDULE_HOURS.on)} to ${formatClock(SCHEDULE_HOURS.off)}. Sunrise starts at ${formatClock(SCHEDULE_HOURS.rise)}, sunset at ${formatClock(SCHEDULE_HOURS.sunset)}. Peak output is ${LIGHT_PERCENT}%.` },
  ],
  Crabs: [
    { heading: 'Caribbean hermit crab', text: 'The four animated crabs represent Coenobita clypeatus, also known as purple pinchers.' },
    { heading: 'Explore', text: 'Use the Crab’s-eye camera to see the legs and eyes up close. The habitat has fresh- and saltwater pools, hides and spare shells.' },
  ],
} satisfies Record<Exclude<CareTab, 'Live'>, readonly CareSection[]>

export const INFO_TITLE = 'Habitat details'
export const CLOSE_INFO = 'Close Info'
