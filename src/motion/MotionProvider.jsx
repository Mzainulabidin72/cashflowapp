import { createContext, useContext, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import Lenis from 'lenis'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(ScrollTrigger, useGSAP)

const MotionContext = createContext(null)

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useMotion() {
  return useContext(MotionContext)
}

export function MotionProvider({ children }) {
  const location = useLocation()
  const lenisRef = useRef(null)
  const pageRef = useRef(null)

  useEffect(() => {
    if (prefersReducedMotion()) return undefined

    const lenis = new Lenis({
      duration: 1.05,
      smoothWheel: true,
      syncTouch: false,
      touchMultiplier: 1,
      wheelMultiplier: 1,
      autoResize: true,
    })
    lenisRef.current = lenis

    const updateScrollTrigger = () => ScrollTrigger.update()
    lenis.on('scroll', updateScrollTrigger)

    const raf = (time) => lenis.raf(time * 1000)
    gsap.ticker.add(raf)
    gsap.ticker.lagSmoothing(0)

    return () => {
      gsap.ticker.remove(raf)
      lenis.off('scroll', updateScrollTrigger)
      lenis.destroy()
      lenisRef.current = null
    }
  }, [])

  useEffect(() => {
    const lenis = lenisRef.current
    if (lenis) {
      lenis.start()
      lenis.scrollTo(location.hash ? location.hash : 0, { immediate: true })
    } else if (!location.hash) {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
    requestAnimationFrame(() => {
      ScrollTrigger.refresh()
    })
  }, [location.pathname, location.hash])

  useGSAP(
    () => {
      if (prefersReducedMotion()) return

      const root = pageRef.current
      if (!root) return

      const excluded = (element) =>
        element.closest('[role="dialog"], .bk-modal-overlay, [data-motion-disabled]')

      const headings = gsap.utils
        .toArray('h1, h2, [data-motion-heading]')
        .filter((element) => root.contains(element) && !excluded(element))
        .slice(0, 6)
      const subtitles = gsap.utils
        .toArray('[data-motion-subtitle], .login-subtitle')
        .filter((element) => root.contains(element) && !excluded(element))
        .slice(0, 4)
      const cards = gsap.utils
        .toArray('.bk-stat-row > *, [data-motion-card], [class*="kpi-card"], [class*="stat-card"]')
        .filter((element) => root.contains(element) && !excluded(element))
        .slice(0, 20)
      const reveals = gsap.utils
        .toArray('[data-motion-reveal], section, table, [class*="-section"]')
        .filter((element) => root.contains(element) && !excluded(element))
        .slice(0, 20)

      if (headings.length) {
        gsap.from(headings, {
          opacity: 0,
          y: 12,
          duration: 0.48,
          stagger: 0.06,
          ease: 'power2.out',
          clearProps: 'transform',
        })
      }

      if (subtitles.length) {
        gsap.from(subtitles, {
          opacity: 0,
          y: 8,
          duration: 0.38,
          delay: 0.08,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'transform',
        })
      }

      if (cards.length) {
        gsap.from(cards, {
          opacity: 0,
          y: 16,
          scale: 0.985,
          duration: 0.48,
          delay: 0.12,
          stagger: 0.055,
          ease: 'power2.out',
          clearProps: 'transform',
        })
      }

      reveals.forEach((element) => {
        gsap.fromTo(
          element,
          { opacity: 0, y: 14 },
          {
            opacity: 1,
            y: 0,
            duration: 0.55,
            ease: 'power2.out',
            clearProps: 'transform',
            scrollTrigger: {
              trigger: element,
              start: 'top 88%',
              once: true,
            },
          },
        )
      })

      ScrollTrigger.refresh()
    },
    { scope: pageRef, dependencies: [location.pathname] },
  )

  return (
    <MotionContext.Provider value={{ lenis: lenisRef, gsap, ScrollTrigger }}>
      <div
        ref={pageRef}
        className="motion-page"
        key={location.pathname}
      >
        {children}
      </div>
    </MotionContext.Provider>
  )
}
