import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

export function usePageEntrance(selector = '[data-motion-page]') {
  const ref = useRef(null)

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const scope = ref.current
      if (!scope) return
      gsap.from(scope.querySelectorAll(`${selector} h1, ${selector} [data-motion-heading]`), {
        opacity: 0,
        y: 12,
        duration: 0.48,
        stagger: 0.06,
        ease: 'power2.out',
      })
    },
    { scope: ref },
  )

  return ref
}

export function useScrollReveal(selector = '[data-motion-reveal]') {
  const ref = useRef(null)

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const elements = ref.current?.querySelectorAll(selector)
      if (!elements?.length) return

      elements.forEach((element) => {
        gsap.fromTo(
          element,
          { opacity: 0, y: 14 },
          {
            opacity: 1,
            y: 0,
            duration: 0.55,
            ease: 'power2.out',
            scrollTrigger: { trigger: element, start: 'top 88%', once: true },
          },
        )
      })
    },
    { scope: ref, revertOnUpdate: true },
  )

  return ref
}

export function useStaggerAnimation(selector = '[data-motion-card]') {
  const ref = useRef(null)

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const elements = ref.current?.querySelectorAll(selector)
      if (!elements?.length) return
      gsap.from(elements, {
        opacity: 0,
        y: 16,
        duration: 0.48,
        stagger: 0.055,
        ease: 'power2.out',
      })
    },
    { scope: ref },
  )

  return ref
}
