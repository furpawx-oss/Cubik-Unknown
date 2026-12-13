# Final Polish: 1P Camera Poses, Rigid Physics Collisions & WebSocket Multiplayer Sync

Complete the remaining systems to ensure flawless first-person body awareness, robust rigid body props physics, and server-authoritative multiplayer combat and capsule collision syncing.

## User Review & Critical Decisions

> [!IMPORTANT]
> The user confirmed the following preferences:
> - **1P Camera & Body Poses**: Smooth First Person Head Bob and Torso Anchor (seeing torso, arms, and legs when looking down without clipping).
> - **World Physics Collisions**: Rigorous Rigid Body Collision Boxes for World Props and hazards.
> - **Multiplayer Sync**: Real-time Capsule Collisions & Server Authority via WebSocket.

## 1. Overview & Core Concept

- **What It Does**: Implements smooth head-bone tracking and torso anchoring for the 1P camera, solid Cannon-es / custom rigid body collision resolution for world props and placed turrets/mines, and server-authoritative player capsule collision relay.
- **Key Value**: Delivers immersive survival mechanics with zero clipping, accurate physics interactions, and synchronized multiplayer gameplay.

## 2. User Experience & Visual Design

- **Visual Posture**: Clean, utilitarian survival aesthetic with realistic first-person perspective where the player's torso and limbs remain visible when looking down.
- **Physics Feedback**: Solid impact responses when colliding with world props, turrets, and other players.

## 3. Key Product Decisions & Trade-Offs

- **Decision**: Server-Authoritative WebSocket Capsule Sync.
- **Why**: Prevents player clipping and ensures fair combat hit registration in multiplayer sessions.

## 4. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────┐
│              BaseplateViewport & WeaponsManager         │
└───────────────┬────────────────────────┬───────────────┘
                │                        │
       ┌────────▼────────┐      ┌────────▼────────┐
       │ 1P Camera & Rig │      │ PhysicsManager  │
       │ (Head-bone 1P)  │      │ (Rigid Colliders)│
       └─────────────────┘      └─────────┬───────┘
                                          │
                                 ┌────────▼────────┐
                                 │ Multiplayer WS  │
                                 │ (Server Auth)   │
                                 └─────────────────┘
```
