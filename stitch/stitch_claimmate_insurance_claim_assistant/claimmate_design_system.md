---
name: "ClaimMate"
description: "A calm, trustworthy mobile web design system for guiding drivers in Zimbabwe from car crash to complete insurance claim."
---

## Overview

ClaimMate is designed for drivers in Zimbabwe immediately after a car accident—a high-stress moment where clarity, calm, and plain language matter most. The interface uses a **Dark Navy Glassmorphism** aesthetic: a deep `#092742` navy canvas with a soft neon-pear (`#D2FA00`) ambient glow, frosted glass cards (`10–15%` ghost white `#FEFFFA` fill with backdrop blur and `20%` ghost-white borders), `16px` rounded corners, and high-contrast `#FEFFFA` typography.

## Colors

The palette pairs a deep **Navy (`#092742`)** background with **Ghost White (`#FEFFFA`)** text and frosted glass borders, and **Neon Pear (`#D2FA00`)** reserved strictly for the main button on each screen (with `#092742` navy text), progress bars, active icons, and soft glow.

- **Primary Accent (`#D2FA00`):** Main CTA buttons (with `#092742` text), progress bars, active navigation icons, and ambient glow.
- **Success (Green):** Completed checklist items and verified photo boxes (paired with a tick icon).
- **Warning (Amber):** Scene safety warnings and missing-evidence reminders.
- **Error / Emergency (Red):** Reserved solely for the "Emergency help" button.

```yaml
colors:
  success: "#D2FA00"
  on-success: "#092742"
  success-container: "#133B5E"
  on-success-container: "#D2FA00"
  warning: "#FF8A3D"
  on-warning: "#092742"
  warning-container: "#FF8A3D"
  on-warning-container: "#092742"
  light:
    primary: "#1B365D"
    on-primary: "#FFFFFF"
    primary-container: "#D6E3FF"
    on-primary-container: "#001B3D"
    secondary: "#465F88"
    on-secondary: "#FFFFFF"
    secondary-container: "#ECF0FF"
    on-secondary-container: "#143057"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFEBEB"
    on-error-container: "#93000A"
    background: "#FFFFFF"
    on-background: "#1A1B1E"
    surface: "#FFFFFF"
    on-surface: "#1A1B1E"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F5F7FA"
    surface-container: "#EBEEF4"
    surface-container-high: "#E2E6EE"
    on-surface-variant: "#44474E"
    outline: "#74777F"
    outline-variant: "#C4C6CF"
  dark:
    primary: "#D2FA00"
    on-primary: "#092742"
    primary-container: "#133B5E"
    on-primary-container: "#FEFFFA"
    secondary: "#D2FA00"
    on-secondary: "#092742"
    secondary-container: "#163D61"
    on-secondary-container: "#FEFFFA"
    error: "#FF4D5E"
    on-error: "#282928"
    error-container: "#FF4D5E"
    on-error-container: "#282928"
    background: "#092742"
    on-background: "#FEFFFA"
    surface: "#092742"
    on-surface: "#FEFFFA"
    surface-container-lowest: "#061B2E"
    surface-container-low: "#0F3150"
    surface-container: "#163D61"
    surface-container-high: "#1E4B73"
    on-surface-variant: "#FEFFFA"
    outline: "#748FA9"
    outline-variant: "#2B5175"
```

## Typography

Typography prioritizes effortless legibility under stress. **Alata** gives headlines a clean, geometric, and approachable presence. **Lato** handles all body copy, form fields, and buttons with open counters and high readability on mobile screens. **Spline Sans Mono** is reserved for claim reference numbers (`CM-0001`), licence numbers, and vehicle registration plates.

```yaml
typography:
  display-lg:
    fontFamily: "Alata"
    fontSize: 36px
    fontWeight: 400
    lineHeight: 44px
    letterSpacing: -0.25px
  display-lg-mobile:
    fontFamily: "Alata"
    fontSize: 28px
    fontWeight: 400
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Alata"
    fontSize: 26px
    fontWeight: 400
    lineHeight: 32px
    letterSpacing: 0px
  headline-md:
    fontFamily: "Alata"
    fontSize: 22px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Lato"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Lato"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Lato"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Lato"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Lato"
    fontSize: 13px
    fontWeight: 700
    lineHeight: 18px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Lato"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0.25px
```

## Layout & Spacing

ClaimMate uses a **Mobile-First Fluid Grid** built for a `390px` viewport with generous `20px` horizontal page margins and `16px`–`24px` vertical gaps between cards. Touch targets are large (`min-h-12` to `min-h-14`) so drivers can tap accurately with one hand.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 20px
```

## Elevation & Depth

Depth is conveyed through **Tonal Layers** and **Low-Contrast Outlines** rather than heavy drop shadows. Primary cards sit on soft tinted containers (`surface-container-low`) or crisp white cards with `1px` `outline-variant` borders. Sticky bottom bars and navigation bars use a clean top hairline border to separate from scrolling content.

## Shapes

Generous rounded corners reinforce a calm, approachable tone. Cards and primary action blocks use `rounded-xl` (`20px`), buttons and form inputs use `rounded-lg` (`14px`), and status badges use `rounded-full` pills.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 14px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Motion is gentle, fast, and reassuring. Button taps and state transitions respond within `120ms` using `ease-out`, while step transitions decelerate smoothly over `220ms`. Nothing bounces, loops, or distracts.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Calm, plain, and reassuring. Write like a helpful friend standing beside the driver ("Take a photo of their licence", never "Upload driver credentials").
- **Capitalisation:** Sentence case everywhere—headings, buttons, labels, and navigation items.
- **One main action:** Every screen highlights one clear primary button so the user never has to guess what to tap next.
- **Local context:** Use authentic Zimbabwean locations, vehicle plates (e.g., `AEZ 4821`), insurers (e.g., `Old Mutual`, `NicozDiamond`, `Alliance Insurance`), and currency (`USD`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
