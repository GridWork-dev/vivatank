import { useFrame } from '@react-three/fiber'

type Clock = {
  playing: boolean
  hours: number
  speed: 1 | 4
  setHours: (hours: number) => void
}

/** Run before the cameras and materials read the current light. */
export function createDayClock(
  getClock: () => Clock,
  advanceTime: (hours: number, seconds: number, speed: 1 | 4) => number,
  setLiveLook: (hours: number) => void,
) {
  return function DayClock() {
    useFrame((_, delta) => {
      const { playing, hours, speed, setHours } = getClock()
      // Cap the step when a background tab resumes.
      if (playing) setHours(advanceTime(hours, Math.min(delta, 0.1), speed))
      setLiveLook(getClock().hours)
    }, -2)
    return null
  }
}
