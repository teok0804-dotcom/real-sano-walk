import {
  EntityManager,
  GameEntity,
  Vehicle,
  Path,
  FollowPathBehavior,
  ObstacleAvoidanceBehavior,
  SeparationBehavior,
  Vector3 as YukaVector3,
} from 'yuka';

const TWO_PI = Math.PI * 2;

function lerpNum(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Mirrors `ekimaeCenterX(z)` in `src/world/propsAndLife.js` so Yuka vehicles and
 * sidewalk pedestrians track the exact real-world centerline of 駅前通り.
 */
function ekimaeCenterX(z) {
  if (z <= 81.3) return lerpNum(-7.9, -8.2, (z - 28) / (81.3 - 28));
  if (z <= 165.3) return lerpNum(-8.2, -10.7, (z - 81.3) / (165.3 - 81.3));
  if (z <= 250.2) return lerpNum(-10.7, -13.9, (z - 165.3) / (250.2 - 165.3));
  return lerpNum(-13.9, -41.6, Math.min(1, Math.max(0, (z - 250.2) / (309.8 - 250.2))));
}

/**
 * Exact static obstacle discs derived from `src/world/stationPlaza.js` collision bounds
 * so pedestrians steer organically around the おしどり fountain, planters, monuments & booths.
 */
const DEFAULT_PLAZA_OBSTACLES = [
  // Central おしどり fountain basin rim (Ø 10.0m, r=5.15m + clearance)
  { id: 'fountain_rim', x: -8.4, z: 9.0, radius: 5.5, kind: 'fountain' },
  // NW stepped ribbed grey-stone planters
  { id: 'planter_nw_1', x: -17.4, z: 1.4, radius: 3.4, kind: 'planter' },
  { id: 'planter_nw_2', x: -15.6, z: 5.8, radius: 2.8, kind: 'planter' },
  // NE stepped planter & Katakuri clock tower pad
  { id: 'planter_ne', x: 0.95, z: 1.2, radius: 3.0, kind: 'planter' },
  { id: 'katakuri_pad', x: 0.8, z: -1.8, radius: 1.0, kind: 'monument' },
  // Double-ring monument cheek piers (center stays wide open for walking!)
  { id: 'ring_cheek_w', x: -11.52, z: 19.8, radius: 0.72, kind: 'monument' },
  { id: 'ring_cheek_e', x: -5.28, z: 19.8, radius: 0.72, kind: 'monument' },
  // East 3-slit monument, seseragi stream basin & Shiba stele
  { id: 'east_screen', x: 4.2, z: 4.6, radius: 1.65, kind: 'monument' },
  { id: 'seseragi_basin', x: 8.2, z: 7.6, radius: 3.5, kind: 'fountain' },
  { id: 'shiba_stele', x: -19.5, z: 12.8, radius: 1.45, kind: 'monument' },
  // Phone booths, lecterns & area map board
  { id: 'phone_booths', x: 7.5, z: -14.2, radius: 1.6, kind: 'prop' },
  { id: 'lecterns_e', x: 4.2, z: -14.2, radius: 1.5, kind: 'prop' },
  { id: 'lecterns_w', x: -16.3, z: -14.8, radius: 1.4, kind: 'prop' },
  { id: 'area_map', x: 27.5, z: -24.5, radius: 1.9, kind: 'prop' },
];

/** Default pedestrian sidewalk & plaza promenade routes in Sano City. */
function buildDefaultPedestrianRoutes() {
  return [
    {
      id: 'plaza_loop_west',
      swLift: 0.22,
      loop: true,
      speed: 1.24,
      points: [
        [-8.4, -8.5],
        [-11.8, -2.5],
        [-14.8, 3.8],
        [-15.2, 10.6],
        [-12.5, 16.5],
        [-8.4, 21.8],
        [-4.2, 16.5],
        [-1.4, 9.8],
        [-2.8, 3.6],
        [-6.2, -3.5],
      ],
    },
    {
      id: 'ekimae_west_sidewalk',
      swLift: 0.203,
      loop: true,
      speed: 1.26,
      points: [
        [ekimaeCenterX(36) - 6.8, 36],
        [ekimaeCenterX(92) - 6.8, 92],
        [ekimaeCenterX(148) - 6.8, 148],
        [ekimaeCenterX(202) - 6.8, 202],
        [ekimaeCenterX(244) - 6.8, 244],
        [ekimaeCenterX(244) - 7.6, 244],
        [ekimaeCenterX(202) - 7.6, 202],
        [ekimaeCenterX(148) - 7.6, 148],
        [ekimaeCenterX(92) - 7.6, 92],
        [ekimaeCenterX(36) - 7.6, 36],
      ],
    },
    {
      id: 'ekimae_east_sidewalk',
      swLift: 0.203,
      loop: true,
      speed: 1.30,
      points: [
        [ekimaeCenterX(242) + 6.9, 242],
        [ekimaeCenterX(185) + 6.9, 185],
        [ekimaeCenterX(125) + 6.9, 125],
        [ekimaeCenterX(70) + 6.9, 70],
        [ekimaeCenterX(36) + 6.9, 36],
        [ekimaeCenterX(36) + 7.7, 36],
        [ekimaeCenterX(70) + 7.7, 70],
        [ekimaeCenterX(125) + 7.7, 125],
        [ekimaeCenterX(185) + 7.7, 185],
        [ekimaeCenterX(242) + 7.7, 242],
      ],
    },
    {
      id: 'reiheishi_south_sidewalk',
      swLift: 0.19,
      loop: true,
      speed: 1.18,
      points: [
        [-28, 315.4],
        [-72, 313.2],
        [-120, 310.8],
        [-170, 308.4],
        [-170, 309.4],
        [-120, 311.8],
        [-72, 314.2],
        [-28, 316.4],
      ],
    },
    {
      id: 'daishi_sando',
      swLift: 0.04,
      loop: true,
      speed: 1.08,
      points: [
        [-592, 536],
        [-618, 556],
        [-642, 574],
        [-640, 576.5],
        [-616, 558.5],
        [-590, 538.5],
      ],
    },
    {
      id: 'shiroyama_park_walk',
      swLift: 0.04,
      loop: true,
      speed: 1.06,
      points: [
        [-5.5, -268],
        [-9.5, -284],
        [-12.5, -298],
        [-10.2, -299.5],
        [-7.2, -285],
        [-3.2, -269],
      ],
    },
    {
      id: 'ekimae_west_south',
      swLift: 0.203,
      loop: true,
      speed: 1.21,
      points: [
        [ekimaeCenterX(198) - 7.1, 198],
        [ekimaeCenterX(230) - 7.1, 230],
        [ekimaeCenterX(258) - 7.2, 258],
        [ekimaeCenterX(258) - 8.1, 258],
        [ekimaeCenterX(230) - 8.1, 230],
        [ekimaeCenterX(198) - 8.1, 198],
      ],
    },
    {
      id: 'ekimae_east_south',
      swLift: 0.203,
      loop: true,
      speed: 1.23,
      points: [
        [ekimaeCenterX(250) + 7.2, 250],
        [ekimaeCenterX(220) + 7.2, 220],
        [ekimaeCenterX(192) + 7.2, 192],
        [ekimaeCenterX(192) + 8.0, 192],
        [ekimaeCenterX(220) + 8.0, 220],
        [ekimaeCenterX(250) + 8.0, 250],
      ],
    },
    {
      id: 'reiheishi_north_sidewalk',
      swLift: 0.19,
      loop: true,
      speed: 1.15,
      points: [
        [-210, 292.6],
        [-152, 295.4],
        [-98, 298.0],
        [-56, 300.2],
        [-56, 299.2],
        [-98, 297.0],
        [-152, 294.4],
        [-210, 291.6],
      ],
    },
  ];
}

/**
 * Default left-hand-drive Japanese street vehicle routes along 駅前通り and 日光例幣使街道.
 * Coordinates match `propsAndLife.js` (`+X=East`, `+Z=South`, so southbound lane is `+2.35`).
 */
function buildDefaultVehicleRoutes() {
  const ewLaneZ = (x, offset) => 309.8 + (x + 41.6) * 0.05 + offset;
  return [
    {
      id: 'ekimae_southbound',
      axis: 'z',
      dir: 1,
      speed: 7.4,
      points: [
        [ekimaeCenterX(36) + 2.35, 36],
        [ekimaeCenterX(82) + 2.35, 82],
        [ekimaeCenterX(140) + 2.35, 140],
        [ekimaeCenterX(190) + 2.35, 190],
        [ekimaeCenterX(252) + 2.35, 252],
      ],
    },
    {
      id: 'ekimae_northbound',
      axis: 'z',
      dir: -1,
      speed: 7.8,
      points: [
        [ekimaeCenterX(252) - 2.35, 252],
        [ekimaeCenterX(190) - 2.35, 190],
        [ekimaeCenterX(140) - 2.35, 140],
        [ekimaeCenterX(82) - 2.35, 82],
        [ekimaeCenterX(36) - 2.35, 36],
      ],
    },
    {
      id: 'reiheishi_eastbound',
      axis: 'x',
      dir: 1,
      speed: 7.0,
      points: [
        [-210, ewLaneZ(-210, -2.0)],
        [-130, ewLaneZ(-130, -2.0)],
        [-42, ewLaneZ(-42, -2.0)],
        [24, ewLaneZ(24, -2.0)],
        [82, ewLaneZ(82, -2.0)],
      ],
    },
    {
      id: 'reiheishi_westbound',
      axis: 'x',
      dir: -1,
      speed: 8.1,
      points: [
        [82, ewLaneZ(82, 2.0)],
        [24, ewLaneZ(24, 2.0)],
        [-42, ewLaneZ(-42, 2.0)],
        [-130, ewLaneZ(-130, 2.0)],
        [-210, ewLaneZ(-210, 2.0)],
      ],
    },
    {
      id: 'ekimae_southbound_taxi',
      axis: 'z',
      dir: 1,
      speed: 7.2,
      points: [
        [ekimaeCenterX(118) + 2.35, 118],
        [ekimaeCenterX(170) + 2.35, 170],
        [ekimaeCenterX(220) + 2.35, 220],
        [ekimaeCenterX(258) + 2.35, 258],
      ],
    },
    {
      id: 'ekimae_northbound_sedan',
      axis: 'z',
      dir: -1,
      speed: 8.2,
      points: [
        [ekimaeCenterX(232) - 2.35, 232],
        [ekimaeCenterX(165) - 2.35, 165],
        [ekimaeCenterX(100) - 2.35, 100],
        [ekimaeCenterX(38) - 2.35, 38],
      ],
    },
    {
      id: 'reiheishi_eastbound_west',
      axis: 'x',
      dir: 1,
      speed: 6.9,
      points: [
        [-280, ewLaneZ(-280, -2.0)],
        [-200, ewLaneZ(-200, -2.0)],
        [-125, ewLaneZ(-125, -2.0)],
        [-52, ewLaneZ(-52, -2.0)],
      ],
    },
  ];
}

function buildYukaPath(pointsXZ, loop = true) {
  const path = new Path();
  path.loop = loop;
  for (let i = 0; i < pointsXZ.length; i++) {
    path.add(new YukaVector3(pointsXZ[i][0], 0, pointsXZ[i][1]));
  }
  return path;
}

function normalizeAngleDelta(target, current) {
  let diff = (target - current) % TWO_PI;
  if (diff > Math.PI) diff -= TWO_PI;
  if (diff < -Math.PI) diff += TWO_PI;
  return diff;
}

/**
 * Yuka-powered pedestrian & street vehicle steering controller for Real Sano Walk.
 *
 * Uses `EntityManager`, `Vehicle`, `Path`, `FollowPathBehavior`,
 * `ObstacleAvoidanceBehavior`, and `SeparationBehavior` to steer agents cleanly around
 * fountains, planters, railway crossings, buildings, and the player with ZERO
 * per-frame heap allocations in `update()`.
 */
export class SanoYukaCrowdController {
  /**
   * @param {object} [options]
   * @param {object} [options.terrain] TerrainSystem providing `getHeightAt(x, z)`.
   * @param {object} [options.meta] `meta.json` containing `railwayCrossings`.
   * @param {'off'|'low'|'normal'} [options.crowdLevel='low'] Initial crowd density.
   * @param {Array<{id?:string,x:number,z:number,radius:number,kind?:string}>} [options.extraObstacles]
   * @param {Array} [options.pedestrianRoutes] Custom pedestrian route specs.
   * @param {Array} [options.vehicleRoutes] Custom vehicle route specs.
   * @param {number} [options.maxPedestrians] Override active cap in `'normal'` mode.
   * @param {number} [options.maxVehicles] Override active cap in `'normal'` mode.
   * @param {number} [options.playerRadius=0.9] Avoidance radius around the player.
   */
  constructor(options = {}) {
    this.terrain = options.terrain || null;
    this.meta = options.meta || null;
    this.crowdLevel = options.crowdLevel || 'low';
    this.playerRadius = Number.isFinite(options.playerRadius) ? options.playerRadius : 0.9;

    this.entityManager = new EntityManager();
    this.pedEntityManager = new EntityManager();
    this.carEntityManager = new EntityManager();

    this.obstacles = [];
    this.pedObstacles = [];
    this.buildingCircles = [];
    this.crossings = [];
    this._crossingById = new Map();

    // Dynamic player entity shared with pedestrian & vehicle obstacle avoidance
    this.playerEntity = new GameEntity();
    this.playerEntity.name = 'player';
    this.playerEntity.boundingRadius = this.playerRadius;
    this.playerEntity.position.set(9999, 0, 9999);
    this.entityManager.add(this.playerEntity);

    this.pedestrians = [];
    this.vehicles = [];
    this.pedestrianStates = [];
    this.vehicleStates = [];
    this._pedEntities = [];
    this._carEntities = [];

    // 1. Seed station plaza fountains, planters, monuments & booths
    for (let i = 0; i < DEFAULT_PLAZA_OBSTACLES.length; i++) {
      const o = DEFAULT_PLAZA_OBSTACLES[i];
      this.addObstacle(o.x, o.z, o.radius, o.id, o.kind);
    }
    this.pedObstacles.push(this.playerEntity);

    // 2. Seed extra caller-provided obstacles
    if (Array.isArray(options.extraObstacles)) {
      for (let i = 0; i < options.extraObstacles.length; i++) {
        const o = options.extraObstacles[i];
        if (o && Number.isFinite(o.x) && Number.isFinite(o.z)) {
          this.addObstacle(o.x, o.z, o.radius ?? 1.5, o.id || `extra_${i}`, o.kind || 'custom');
        }
      }
    }

    // 3. Seed railway crossings from meta.json for gate-yield & warning awareness
    const rcList = this.meta?.railwayCrossings;
    if (Array.isArray(rcList)) {
      for (let i = 0; i < rcList.length; i++) {
        const rc = rcList[i];
        if (!Number.isFinite(rc.x) || !Number.isFinite(rc.z)) continue;
        const entry = {
          id: rc.id || `rc_${i}`,
          name: rc.name || rc.id || `crossing_${i}`,
          x: rc.x,
          z: rc.z,
          radius: Math.max(4.5, (rc.roadWidth || 6.5) * 0.55),
          active: false,
          obstacle: null,
        };
        const obs = new GameEntity();
        obs.name = entry.id;
        obs.boundingRadius = entry.radius;
        obs.position.set(rc.x, 0, rc.z);
        entry.obstacle = obs;
        this.crossings.push(entry);
        this._crossingById.set(entry.id, entry);
      }
    }

    // 4. Spawn sidewalk-following pedestrians
    const pedRoutes = Array.isArray(options.pedestrianRoutes)
      ? options.pedestrianRoutes
      : buildDefaultPedestrianRoutes();
    const pedCount = Number.isFinite(options.maxPedestrians)
      ? Math.max(0, Math.min(options.maxPedestrians, pedRoutes.length))
      : pedRoutes.length;

    for (let i = 0; i < pedCount; i++) {
      this._createPedestrian(pedRoutes[i], i);
    }

    // 5. Spawn left-hand-drive street vehicles
    const carRoutes = Array.isArray(options.vehicleRoutes)
      ? options.vehicleRoutes
      : buildDefaultVehicleRoutes();
    const carCount = Number.isFinite(options.maxVehicles)
      ? Math.max(0, Math.min(options.maxVehicles, carRoutes.length))
      : carRoutes.length;

    for (let i = 0; i < carCount; i++) {
      this._createVehicle(carRoutes[i], i);
    }

    this.setCrowdLevel(this.crowdLevel);
  }

  /**
   * Registers a static circular obstacle (fountain, planter, monument, pole, etc.).
   * Pedestrians smoothly steer around it via Yuka's `ObstacleAvoidanceBehavior`.
   */
  addObstacle(x, z, radius = 1.5, id = 'obstacle', kind = 'static') {
    const ent = new GameEntity();
    ent.name = id;
    ent.boundingRadius = Math.max(0.25, radius);
    ent.position.set(x, 0, z);
    const rec = { id, kind, x, z, radius: ent.boundingRadius, entity: ent };
    this.obstacles.push(rec);
    this.pedObstacles.push(ent);
    return rec;
  }

  /**
   * Registers building footprint bounding circles so steered pedestrians never clip into walls.
   * Uses lightweight centroid + clamped radius computed once at registration time.
   *
   * @param {Array<{id?:string|number, cx?:number, cz?:number, poly?:Array<[number,number]>}>} buildings
   * @param {number} [maxCount=120] Cap obstacle count to keep steering crisp on mobile.
   */
  addBuildingObstacles(buildings, maxCount = 120) {
    if (!Array.isArray(buildings)) return 0;
    let added = 0;
    for (let i = 0; i < buildings.length && added < maxCount; i++) {
      const b = buildings[i];
      if (!b) continue;
      let cx = b.cx;
      let cz = b.cz;
      let r = 3.2;

      if (Array.isArray(b.poly) && b.poly.length >= 3) {
        if (!Number.isFinite(cx) || !Number.isFinite(cz)) {
          cx = 0;
          cz = 0;
          for (let j = 0; j < b.poly.length; j++) {
            cx += b.poly[j][0];
            cz += b.poly[j][1];
          }
          cx /= b.poly.length;
          cz /= b.poly.length;
        }
        let maxD = 0;
        for (let j = 0; j < b.poly.length; j++) {
          const d = Math.hypot(b.poly[j][0] - cx, b.poly[j][1] - cz);
          if (d > maxD) maxD = d;
        }
        // Keep inscribed clearance slightly conservative so sidewalks stay walkable
        r = Math.max(1.8, Math.min(maxD * 0.72, 16));
      }

      if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue;
      this.buildingCircles.push({ id: b.id ?? i, x: cx, z: cz, radius: r });
      added += 1;
    }
    return added;
  }

  _createPedestrian(route, idx) {
    const vehicle = new Vehicle();
    vehicle.name = route.id || `ped_${idx}`;
    vehicle.boundingRadius = 0.48;
    vehicle.maxSpeed = route.speed ?? 1.24;
    vehicle.maxForce = 4.2;
    vehicle.mass = 1.0;

    const path = buildYukaPath(route.points, route.loop !== false);
    const startPt = route.points[0];
    const nextPt = route.points[1] || startPt;
    vehicle.position.set(startPt[0], 0, startPt[1]);

    const follow = new FollowPathBehavior(path, 1.35);
    follow.weight = 1.0;
    const avoid = new ObstacleAvoidanceBehavior(this.pedObstacles);
    avoid.dBoxMinLength = 2.6;
    avoid.brakingWeight = 0.4;
    avoid.weight = 2.6;
    const separation = new SeparationBehavior(this._pedEntities);
    separation.weight = 1.45;

    vehicle.steering.add(follow);
    vehicle.steering.add(avoid);
    vehicle.steering.add(separation);

    const initDx = nextPt[0] - startPt[0];
    const initDz = nextPt[1] - startPt[1];
    const initYaw = Math.atan2(initDx, initDz);
    vehicle.velocity.set(Math.sin(initYaw) * vehicle.maxSpeed * 0.5, 0, Math.cos(initYaw) * vehicle.maxSpeed * 0.5);

    this.pedEntityManager.add(vehicle);
    this._pedEntities.push(vehicle);

    const state = {
      id: vehicle.name,
      kind: 'pedestrian',
      x: startPt[0],
      y: this._sampleY(startPt[0], startPt[1], route.swLift ?? 0.2),
      z: startPt[1],
      yaw: initYaw,
      speed: 0,
      vx: 0,
      vz: 0,
      active: true,
      yielded: false,
      swLift: route.swLift ?? 0.2,
      strideTime: idx * 1.7,
    };

    this.pedestrianStates.push(state);
    this.pedestrians.push({
      id: vehicle.name,
      entity: vehicle,
      path,
      followBehavior: follow,
      avoidBehavior: avoid,
      separationBehavior: separation,
      baseMaxSpeed: vehicle.maxSpeed,
      swLift: route.swLift ?? 0.2,
      startX: startPt[0],
      startZ: startPt[1],
      state,
      boundMesh: null,
      active: true,
    });
  }

  _createVehicle(route, idx) {
    const vehicle = new Vehicle();
    vehicle.name = route.id || `car_${idx}`;
    vehicle.boundingRadius = 2.4;
    vehicle.maxSpeed = route.speed ?? 7.4;
    vehicle.maxForce = 11.5;
    vehicle.mass = 1.0;

    const path = buildYukaPath(route.points, false);
    const startPt = route.points[0];
    const endPt = route.points[route.points.length - 1];
    const nextPt = route.points[1] || endPt;
    vehicle.position.set(startPt[0], 0, startPt[1]);

    const follow = new FollowPathBehavior(path, 4.5);
    follow.weight = 1.0;
    const carObstacles = [this.playerEntity];
    const avoid = new ObstacleAvoidanceBehavior(carObstacles);
    avoid.dBoxMinLength = 7.5;
    avoid.brakingWeight = 0.65;
    avoid.weight = 2.4;
    const separation = new SeparationBehavior(this._carEntities);
    separation.weight = 1.6;

    vehicle.steering.add(follow);
    vehicle.steering.add(avoid);
    vehicle.steering.add(separation);

    const initYaw = Math.atan2(nextPt[0] - startPt[0], nextPt[1] - startPt[1]);
    vehicle.velocity.set(Math.sin(initYaw) * vehicle.maxSpeed * 0.6, 0, Math.cos(initYaw) * vehicle.maxSpeed * 0.6);

    this.carEntityManager.add(vehicle);
    this._carEntities.push(vehicle);

    const state = {
      id: vehicle.name,
      kind: 'vehicle',
      axis: route.axis || 'z',
      dir: route.dir || 1,
      x: startPt[0],
      y: this._sampleY(startPt[0], startPt[1], 0.05),
      z: startPt[1],
      yaw: initYaw,
      speed: 0,
      vx: 0,
      vz: 0,
      active: true,
      yielded: false,
    };

    this.vehicleStates.push(state);
    this.vehicles.push({
      id: vehicle.name,
      entity: vehicle,
      path,
      followBehavior: follow,
      avoidBehavior: avoid,
      separationBehavior: separation,
      baseMaxSpeed: vehicle.maxSpeed,
      axis: route.axis || 'z',
      dir: route.dir || 1,
      startX: startPt[0],
      startZ: startPt[1],
      endX: endPt[0],
      endZ: endPt[1],
      state,
      boundMesh: null,
      active: true,
    });
  }

  _sampleY(x, z, lift) {
    if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
      return this.terrain.getHeightAt(x, z) + lift;
    }
    return lift;
  }

  /** Toggle active gate status for a railway crossing (vehicles/pedestrians yield smoothly). */
  setCrossingActive(crossingId, active) {
    const entry = this._crossingById.get(crossingId);
    if (!entry) return false;
    entry.active = Boolean(active);
    return true;
  }

  getCrossingStates() {
    return this.crossings;
  }

  /**
   * Matches `propsAndLife.setCrowdLevel('off' | 'low' | 'normal')`.
   */
  setCrowdLevel(level) {
    this.crowdLevel = level === 'off' || level === 'normal' ? level : 'low';
    const carLimit = this.crowdLevel === 'off' ? 0 : this.crowdLevel === 'low' ? 4 : this.vehicles.length;
    const pedLimit = this.crowdLevel === 'off' ? 0 : this.crowdLevel === 'low' ? 5 : this.pedestrians.length;

    for (let i = 0; i < this.vehicles.length; i++) {
      const active = i < carLimit;
      const v = this.vehicles[i];
      v.active = active;
      v.entity.active = active;
      v.state.active = active;
      if (v.boundMesh) v.boundMesh.visible = active;
    }

    for (let i = 0; i < this.pedestrians.length; i++) {
      const active = i < pedLimit;
      const p = this.pedestrians[i];
      p.active = active;
      p.entity.active = active;
      p.state.active = active;
      if (p.boundMesh) p.boundMesh.visible = active;
    }
  }

  /** Optional direct binding to Three.js Object3D meshes (zero-alloc transform sync). */
  bindPedestrianMeshes(meshes) {
    if (!Array.isArray(meshes)) return;
    for (let i = 0; i < this.pedestrians.length && i < meshes.length; i++) {
      this.pedestrians[i].boundMesh = meshes[i] || null;
      if (this.pedestrians[i].boundMesh) {
        this.pedestrians[i].boundMesh.visible = this.pedestrians[i].active;
      }
    }
  }

  bindVehicleMeshes(meshes) {
    if (!Array.isArray(meshes)) return;
    for (let i = 0; i < this.vehicles.length && i < meshes.length; i++) {
      this.vehicles[i].boundMesh = meshes[i] || null;
      if (this.vehicles[i].boundMesh) {
        this.vehicles[i].boundMesh.visible = this.vehicles[i].active;
      }
    }
  }

  /**
   * Zero-allocation soft radial push-out guaranteeing pedestrians never clip into
   * fountains, planters, railway crossing closed gates, buildings, or the player.
   */
  _enforceCircleClearance(entity, agentRadius, includeBuildings, checkPlayer) {
    let x = entity.position.x;
    let z = entity.position.z;

    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      const dx = x - o.x;
      const dz = z - o.z;
      const minR = o.radius + agentRadius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minR * minR) {
        const d = Math.sqrt(dSq);
        if (d > 1e-4) {
          const push = (minR - d) / d;
          x += dx * push;
          z += dz * push;
        } else {
          x += minR;
        }
      }
    }

    if (includeBuildings) {
      for (let i = 0; i < this.buildingCircles.length; i++) {
        const b = this.buildingCircles[i];
        const dx = x - b.x;
        const dz = z - b.z;
        const minR = b.radius + agentRadius;
        const dSq = dx * dx + dz * dz;
        if (dSq < minR * minR) {
          const d = Math.sqrt(dSq);
          if (d > 1e-4) {
            const push = (minR - d) / d;
            x += dx * push;
            z += dz * push;
          } else {
            x += minR;
          }
        }
      }
    }

    if (checkPlayer) {
      const px = this.playerEntity.position.x;
      const pz = this.playerEntity.position.z;
      const dx = x - px;
      const dz = z - pz;
      const minR = this.playerRadius + agentRadius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minR * minR) {
        const d = Math.sqrt(dSq);
        if (d > 1e-4) {
          const push = (minR - d) / d;
          x += dx * push;
          z += dz * push;
        } else {
          x += minR;
        }
      }
    }

    entity.position.x = x;
    entity.position.y = 0;
    entity.position.z = z;
  }

  _isBlockedByCrossing(x, z, buffer) {
    for (let i = 0; i < this.crossings.length; i++) {
      const rc = this.crossings[i];
      if (!rc.active) continue;
      const r = rc.radius + buffer;
      const dx = x - rc.x;
      const dz = z - rc.z;
      if (dx * dx + dz * dz <= r * r) return true;
    }
    return false;
  }

  /**
   * Advances Yuka steering simulation for pedestrians & vehicles.
   * ZERO per-frame allocations inside our update loop.
   *
   * @param {number} dt Delta time in seconds.
   * @param {{x:number,y?:number,z:number}|null} [playerPos=null] Current player position.
   * @param {{nsIsGreen?:boolean,ewIsGreen?:boolean}} [signals=null] Optional intersection signal states.
   */
  update(dt, playerPos = null, signals = null) {
    if (this.crowdLevel === 'off') return;
    const clampedDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
    if (clampedDt === 0) return;

    const hasPlayer = playerPos !== null && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z);
    if (hasPlayer) {
      this.playerEntity.position.set(playerPos.x, 0, playerPos.z);
    } else {
      this.playerEntity.position.set(99999, 0, 99999);
    }

    const nsIsGreen = signals ? signals.nsIsGreen !== false : true;
    const ewIsGreen = signals ? signals.ewIsGreen !== false : true;

    // 1. Pre-adjust pedestrian yield state near closed railway crossings
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (!p.active) continue;
      const ent = p.entity;
      const yieldCross = this._isBlockedByCrossing(ent.position.x, ent.position.z, 2.5);
      p.state.yielded = yieldCross;
      ent.maxSpeed = yieldCross ? 0 : p.baseMaxSpeed;
      if (yieldCross) {
        ent.velocity.set(0, 0, 0);
      }
    }

    // 2. Pre-adjust vehicle yield state (player, signals, closed railway crossings)
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.active) continue;
      const ent = v.entity;
      const vx = ent.position.x;
      const vz = ent.position.z;

      let yieldStop = false;
      if (hasPlayer) {
        const dx = playerPos.x - vx;
        const dz = playerPos.z - vz;
        if (dx * dx + dz * dz < 8.5 * 8.5) yieldStop = true;
      }
      if (!yieldStop && v.axis === 'z' && !nsIsGreen && Math.abs(vz - 190) < 9.5) {
        yieldStop = true;
      }
      if (!yieldStop && v.axis === 'x' && !ewIsGreen && Math.abs(vx + 42) < 10.5) {
        yieldStop = true;
      }
      if (!yieldStop && this._isBlockedByCrossing(vx, vz, 5.5)) {
        yieldStop = true;
      }

      v.state.yielded = yieldStop;
      ent.maxSpeed = yieldStop ? 0 : v.baseMaxSpeed;
      if (yieldStop) {
        ent.velocity.multiplyScalar(Math.max(0, 1 - clampedDt * 8));
      }
    }

    // 3. Step Yuka EntityManagers
    this.pedEntityManager.update(clampedDt);
    this.carEntityManager.update(clampedDt);

    // 4. Write out zero-allocation pedestrian state snapshots & enforce hard clearance
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (!p.active) continue;
      const ent = p.entity;
      const st = p.state;

      this._enforceCircleClearance(ent, ent.boundingRadius, true, hasPlayer);

      const x = ent.position.x;
      const z = ent.position.z;
      const vx = ent.velocity.x;
      const vz = ent.velocity.z;
      const spd = Math.hypot(vx, vz);

      // Guard against rare NaN propagation
      if (!Number.isFinite(x) || !Number.isFinite(z)) {
        ent.position.set(p.startX, 0, p.startZ);
        ent.velocity.set(0, 0, 0);
        continue;
      }

      st.x = x;
      st.z = z;
      st.y = this._sampleY(x, z, p.swLift);
      st.vx = vx;
      st.vz = vz;
      st.speed = spd;
      if (spd > 0.08) {
        const targetYaw = Math.atan2(vx, vz);
        st.yaw += normalizeAngleDelta(targetYaw, st.yaw) * Math.min(1, clampedDt * 9);
        st.strideTime += clampedDt * spd * 4.9;
      }

      if (p.boundMesh) {
        p.boundMesh.position.set(st.x, st.y, st.z);
        p.boundMesh.rotation.y = st.yaw;
      }
    }

    // 5. Write out zero-allocation vehicle state snapshots & loop completed routes cleanly
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.active) continue;
      const ent = v.entity;
      const st = v.state;

      ent.position.y = 0;
      const x = ent.position.x;
      const z = ent.position.z;

      if (!Number.isFinite(x) || !Number.isFinite(z)) {
        ent.position.set(v.startX, 0, v.startZ);
        ent.velocity.set(0, 0, 0);
        v.path._index = 0;
        continue;
      }

      // Wrap vehicle cleanly to route start once it finishes the final waypoint
      const edx = x - v.endX;
      const edz = z - v.endZ;
      if (edx * edx + edz * edz < 6.0 * 6.0) {
        ent.position.set(v.startX, 0, v.startZ);
        v.path._index = 0;
      }

      const fx = ent.position.x;
      const fz = ent.position.z;
      const vx = ent.velocity.x;
      const vz = ent.velocity.z;
      const spd = Math.hypot(vx, vz);

      st.x = fx;
      st.z = fz;
      st.y = this._sampleY(fx, fz, 0.05);
      st.vx = vx;
      st.vz = vz;
      st.speed = spd;
      if (spd > 0.25) {
        const targetYaw = Math.atan2(vx, vz);
        st.yaw += normalizeAngleDelta(targetYaw, st.yaw) * Math.min(1, clampedDt * 6.5);
      }

      if (v.boundMesh) {
        v.boundMesh.position.set(st.x, st.y, st.z);
        v.boundMesh.rotation.y = st.yaw;
      }
    }
  }

  getPedestrianStates() {
    return this.pedestrianStates;
  }

  getVehicleStates() {
    return this.vehicleStates;
  }

  getStats() {
    let activePedestrians = 0;
    let activeVehicles = 0;
    for (let i = 0; i < this.pedestrians.length; i++) {
      if (this.pedestrians[i].active) activePedestrians += 1;
    }
    for (let i = 0; i < this.vehicles.length; i++) {
      if (this.vehicles[i].active) activeVehicles += 1;
    }
    return {
      crowdLevel: this.crowdLevel,
      totalPedestrians: this.pedestrians.length,
      activePedestrians,
      totalVehicles: this.vehicles.length,
      activeVehicles,
      obstacleCount: this.obstacles.length,
      buildingObstacleCount: this.buildingCircles.length,
      crossingCount: this.crossings.length,
    };
  }
}

export function createSanoYukaCrowd(options = {}) {
  return new SanoYukaCrowdController(options);
}
