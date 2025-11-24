import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const CITIES = [
  { name: "New York", lat: 40.7128, lon: -74.0060, country: "USA", color: 0xff1744 },
  { name: "London", lat: 51.5074, lon: -0.1278, country: "UK", color: 0x00e5ff },
  { name: "Tokyo", lat: 35.6762, lon: 139.6503, country: "Japan", color: 0x76ff03 },
  { name: "Dubai", lat: 25.2048, lon: 55.2708, country: "UAE", color: 0xffd600 },
  { name: "Sydney", lat: -33.8688, lon: 151.2093, country: "Australia", color: 0xff6e40 },
  { name: "Paris", lat: 48.8566, lon: 2.3522, country: "France", color: 0xd50000 },
  { name: "Singapore", lat: 1.3521, lon: 103.8198, country: "Singapore", color: 0xaa00ff },
  { name: "Mumbai", lat: 19.0760, lon: 72.8777, country: "India", color: 0x00bcd4 },
];

// Camera animation helper
function animateCamera(camera, controls, targetPos, targetLookAt, duration = 1500) {
  const startPos = camera.position.clone();
  const startTarget = controls.target.clone();
  const startTime = Date.now();

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function animate() {
    const elapsed = Date.now() - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = easeInOutCubic(progress);

    camera.position.lerpVectors(startPos, targetPos, eased);
    controls.target.lerpVectors(startTarget, targetLookAt, eased);
    controls.update();

    if (progress < 1) {
      requestAnimationFrame(animate);
    }
  }

  animate();
}

// helper: hex -> #RRGGBB
const hexToString = (c) => `#${c.toString(16).padStart(6, "0")}`;

export default function Globe() {
  const mountRef = useRef(null);
  const [hoveredCity, setHoveredCity] = useState(null);
  const [tooltipPos, setTooltipPos] = useState(null);

  // refs used inside RAF loop and event handlers
  const sceneRef = useRef(null);
  const cameraRef = useRef(null);
  const rendererRef = useRef(null);
  const controlsRef = useRef(null);
  const earthRef = useRef(null);
  const markersRef = useRef({}); // { name: { mesh, worldPos } }
  const markerScreenRef = useRef({}); // { name: { x, y } }
  const raycasterRef = useRef(new THREE.Raycaster());

  useEffect(() => {
    if (!mountRef.current) return;

    const container = mountRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    // cleanup from previous mounts (HMR / StrictMode)
    if (container.__threeCleanup) {
      try { container.__threeCleanup(); } catch (e) {}
      container.__threeCleanup = null;
    }

    // Scene / Camera / Renderer
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020207);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(0, 0, 2.5);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setClearColor(0x020207, 1);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.top = '0';
    renderer.domElement.style.left = '0';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Lights
    const light1 = new THREE.DirectionalLight(0xffffff, 1.0);
    light1.position.set(5, 3, 5);
    scene.add(light1);
    const ambient = new THREE.AmbientLight(0x444444);
    scene.add(ambient);

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.rotateSpeed = 0.5;
    controlsRef.current = controls;

    // Earth
    const R = 1;
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(R, 64, 64),
      new THREE.MeshPhongMaterial({ color: 0x143f4b, shininess: 20, emissive: 0x062229 })
    );
    scene.add(earth);
    earthRef.current = earth;

    function latLonToXYZ(lat, lon, radius = R + 0.01) {
      const phi = (90 - lat) * (Math.PI / 180);
      const theta = (lon + 180) * (Math.PI / 180);
      const x = -radius * Math.sin(phi) * Math.cos(theta);
      const y = radius * Math.cos(phi);
      const z = radius * Math.sin(phi) * Math.sin(theta);
      return new THREE.Vector3(x, y, z);
    }

    // country borders (line mesh) - same approach as earlier
    const lineSegments = [];
    function addBorderRing(ring) {
      const pts = ring.map(([lon, lat]) => latLonToXYZ(lat, lon));
      if (pts.length > 1) lineSegments.push(pts);
    }

    function buildBorders(geojson) {
      lineSegments.length = 0;
      geojson.features.forEach((f) => {
        const { type, coordinates } = f.geometry;
        if (type === 'Polygon') coordinates.forEach((ring) => addBorderRing(ring));
        if (type === 'MultiPolygon') coordinates.forEach((poly) => poly.forEach((ring) => addBorderRing(ring)));
      });

      const positions = [];
      const indices = [];
      let idx = 0;
      lineSegments.forEach((pts) => {
        const start = idx;
        pts.forEach((p) => { positions.push(p.x, p.y, p.z); idx++; });
        for (let i = start; i < idx - 1; i++) { indices.push(i, i + 1); }
        indices.push(idx - 1, start);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
      g.setIndex(indices);

      const mat = new THREE.LineBasicMaterial({ color: 0x00ffcc, linewidth: 1 });
      const lines = new THREE.LineSegments(g, mat);
      scene.add(lines);
    }

    fetch('https://raw.githubusercontent.com/datasets/geo-countries/master/data/countries.geojson')
      .then((r) => r.json())
      .then((json) => buildBorders(json))
      .catch((e) => console.warn('GeoJSON load failed', e));

    // create small sphere markers with pulse rings (independent of earth rotation)
    const markerGeom = new THREE.SphereGeometry(0.015, 16, 16);

    CITIES.forEach((city) => {
      const worldPos = latLonToXYZ(city.lat, city.lon, R + 0.015);
      const mat = new THREE.MeshStandardMaterial({ 
        color: city.color, 
        emissive: city.color, 
        emissiveIntensity: 0.3,
        metalness: 0.2,
        roughness: 0.4
      });
      const mesh = new THREE.Mesh(markerGeom, mat);
      mesh.position.copy(worldPos);
      mesh.userData = { city, originalColor: city.color, originalEmissive: 0.3 };
      scene.add(mesh);

      // Create pulsing ring around marker
      const ringGeom = new THREE.RingGeometry(0.02, 0.025, 32);
      const ringMat = new THREE.MeshBasicMaterial({ 
        color: city.color, 
        transparent: true, 
        opacity: 0.6,
        side: THREE.DoubleSide
      });
      const ring = new THREE.Mesh(ringGeom, ringMat);
      ring.position.copy(worldPos);
      // Orient ring to face outward from globe center
      ring.lookAt(0, 0, 0);
      ring.userData = { isPulseRing: true, city: city.name, baseScale: 1 };
      scene.add(ring);

      markersRef.current[city.name] = { mesh, worldPos, ring };
    });

    // helper: update screen positions for markers (client coords)
    function updateMarkerScreens() {
      const rect = renderer.domElement.getBoundingClientRect();
      const out = {};
      Object.entries(markersRef.current).forEach(([name, { mesh }]) => {
        const world = new THREE.Vector3();
        mesh.getWorldPosition(world);
        const proj = world.clone().project(camera);
        const x = (proj.x * rect.width) / 2 + rect.width / 2 + rect.left;
        const y = -(proj.y * rect.height) / 2 + rect.height / 2 + rect.top;
        out[name] = { x, y, ndc: proj };
      });
      markerScreenRef.current = out;
    }

    // Raycast hover
    function onDocumentMouseMove(e) {
      if (!rendererRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = {
        x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
      };

      const ray = raycasterRef.current;
      ray.setFromCamera(ndc, camera);

      // Reset all markers to original state
      Object.values(markersRef.current).forEach(({ mesh, ring }) => {
        const userData = mesh.userData;
        mesh.material.emissiveIntensity = userData.originalEmissive;
        mesh.scale.set(1, 1, 1);
        if (ring) {
          ring.material.opacity = 0.6;
          ring.scale.set(1, 1, 1);
        }
      });

      // check marker meshes
      const markerList = Object.values(markersRef.current).map((m) => m.mesh);
      const intersects = ray.intersectObjects(markerList, true);

      if (intersects.length > 0) {
        const hit = intersects[0];
        const mesh = hit.object;
        // occlusion: ensure the earth is not between camera and marker
        const earthHits = ray.intersectObject(earth, true);
        const earthOccluded = earthHits && earthHits.length && earthHits[0].distance < hit.distance - 1e-6;
        if (!earthOccluded) {
          const city = mesh.userData.city;
          // Highlight hovered marker
          mesh.material.emissiveIntensity = 0.8;
          mesh.scale.set(1.5, 1.5, 1.5);
          const markerData = markersRef.current[city.name];
          if (markerData && markerData.ring) {
            markerData.ring.material.opacity = 1;
            markerData.ring.scale.set(1.5, 1.5, 1.5);
          }
          setHoveredCity(city);
          // compute tooltip pos from stored screen positions
          const mp = markerScreenRef.current[city.name];
          if (mp) setTooltipPos({ x: mp.x, y: mp.y - 40 });
          return;
        }
      }

      // if nothing hit, clear
      setHoveredCity(null);
      setTooltipPos(null);
    }

    // Attach listeners
    document.addEventListener('mousemove', onDocumentMouseMove);

    // animation loop
    let rafId = null;
    const clock = new THREE.Clock();
    function animate() {
      rafId = requestAnimationFrame(animate);
      const time = clock.getElapsedTime();
      
      // slow earth rotation
      earth.rotation.y += 0.0008;

      // Animate pulse rings
      Object.values(markersRef.current).forEach(({ ring }) => {
        if (ring) {
          const pulse = Math.sin(time * 2) * 0.15 + 1;
          ring.userData.baseScale = pulse;
          const currentScale = ring.scale.x > 1.2 ? ring.scale.x : pulse;
          ring.scale.set(currentScale, currentScale, currentScale);
          ring.material.opacity = 0.6 - (pulse - 1) * 0.3;
        }
      });

      // update marker screen positions for tooltip/legend mapping
      updateMarkerScreens();

      controls.update();
      renderer.render(scene, camera);
    }
    animate();

    // resize handler
    function handleResize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', handleResize);

    // expose legend helpers for React-side callbacks
    container.__getMarkerScreen = () => markerScreenRef.current;
    container.__focusOnCity = (cityName) => {
      const data = markersRef.current[cityName];
      if (!data) return;
      
      const world = new THREE.Vector3();
      data.mesh.getWorldPosition(world);
      
      // Calculate optimal camera position (closer and better angle)
      const cameraDistance = 2.2;
      const targetPos = world.clone().normalize().multiplyScalar(cameraDistance);
      
      // Smooth camera animation
      animateCamera(camera, controls, targetPos, world, 1200);
      
      // Highlight the marker
      Object.values(markersRef.current).forEach(({ mesh, ring }) => {
        mesh.material.emissiveIntensity = mesh.userData.originalEmissive;
        mesh.scale.set(1, 1, 1);
        if (ring) {
          ring.material.opacity = 0.6;
          ring.scale.set(1, 1, 1);
        }
      });
      
      data.mesh.material.emissiveIntensity = 0.8;
      data.mesh.scale.set(1.5, 1.5, 1.5);
      if (data.ring) {
        data.ring.material.opacity = 1;
        data.ring.scale.set(1.5, 1.5, 1.5);
      }
    };

    // cleanup
    const cleanup = () => {
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('mousemove', onDocumentMouseMove);
      if (rafId) cancelAnimationFrame(rafId);
      try {
        renderer.dispose();
      } catch (e) {}
      try {
        if (renderer.domElement && renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
      } catch (e) {}
    };

    container.__threeCleanup = cleanup;
    return cleanup;
  }, []);

  // legend hover handlers use DOM-exposed function to get marker screens
  const handleLegendMouseEnter = (city) => {
    const container = mountRef.current;
    if (!container) return;
    
    // Focus camera on the city with smooth animation
    if (container.__focusOnCity) {
      container.__focusOnCity(city.name);
    }
    
    setHoveredCity(city);
    
    // Show tooltip immediately and update position during animation
    const updateTooltip = () => {
      const screens = container.__getMarkerScreen ? container.__getMarkerScreen() : {};
      const pos = screens && screens[city.name];
      if (pos && hoveredCity?.name === city.name) {
        setTooltipPos({ x: pos.x, y: pos.y - 40 });
      }
    };
    
    // Update immediately
    updateTooltip();
    
    // Continue updating during camera animation
    const interval = setInterval(updateTooltip, 50);
    setTimeout(() => clearInterval(interval), 1300);
  };

  const handleLegendMouseLeave = () => {
    setHoveredCity(null);
    setTooltipPos(null);
  };

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden' }}>
      <div ref={mountRef} style={{ width: '100%', height: '100%', position: 'absolute', inset: 0 }} />

      {/* Tooltip with pointer */}
      {hoveredCity && tooltipPos && (
        <div
          style={{
            position: 'fixed',
            left: tooltipPos.x,
            top: tooltipPos.y,
            transform: 'translate(-50%, -100%)',
            background: 'rgba(12,18,34,0.98)',
            color: '#e6eef6',
            padding: '12px 16px',
            borderRadius: 10,
            border: `2px solid ${hexToString(hoveredCity.color)}`,
            pointerEvents: 'none',
            zIndex: 3000,
            boxShadow: `0 8px 30px rgba(0,0,0,0.6), 0 0 20px ${hexToString(hoveredCity.color)}40`,
            animation: 'tooltipFadeIn 0.3s ease-out'
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 16, color: hexToString(hoveredCity.color), marginBottom: 4 }}>
            {hoveredCity.name}
          </div>
          <div style={{ fontSize: 13, color: '#b6c6d6', marginBottom: 6 }}>{hoveredCity.country}</div>
          <div style={{ fontSize: 11, color: '#90a0b8', borderTop: `1px solid ${hexToString(hoveredCity.color)}30`, paddingTop: 6 }}>
            Lat: {hoveredCity.lat.toFixed(2)}° | Lon: {hoveredCity.lon.toFixed(2)}°
          </div>
          {/* Pointer triangle */}
          <div style={{
            position: 'absolute',
            bottom: -8,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 0,
            height: 0,
            borderLeft: '8px solid transparent',
            borderRight: '8px solid transparent',
            borderTop: `8px solid ${hexToString(hoveredCity.color)}`
          }} />
        </div>
      )}

      {/* Legend */}
      <div style={{ position: 'absolute', right: 24, top: 24, width: 340, zIndex: 2000 }}>
        <div style={{ 
          background: 'rgba(8,10,20,0.95)', 
          borderRadius: 16, 
          padding: 20, 
          boxShadow: '0 12px 40px rgba(0,0,0,0.7)',
          border: '1px solid rgba(139,92,246,0.2)',
          backdropFilter: 'blur(10px)'
        }}>
          <h4 style={{ margin: 0, color: '#e9d5ff', fontSize: 18, fontWeight: 700 }}>🌍 Major Cities</h4>
          <p style={{ margin: '8px 0 16px 0', color: '#a78bfa', fontSize: 13 }}>
            {hoveredCity ? `📍 ${hoveredCity.name}` : 'Hover over a city'}
          </p>

          <div style={{ maxHeight: 400, overflowY: 'auto', overflowX: 'hidden' }}>
            {CITIES.map((city, i) => {
              const active = hoveredCity && hoveredCity.name === city.name;
              return (
                <div
                  key={city.name}
                  onMouseEnter={() => handleLegendMouseEnter(city)}
                  onMouseLeave={() => handleLegendMouseLeave()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 14px',
                    marginBottom: 10,
                    borderRadius: 10,
                    background: active 
                      ? `linear-gradient(135deg, ${hexToString(city.color)}20, ${hexToString(city.color)}10)` 
                      : 'rgba(255,255,255,0.03)',
                    border: active ? `2px solid ${hexToString(city.color)}` : '2px solid transparent',
                    cursor: 'pointer',
                    transition: 'all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
                    transform: active ? 'translateX(8px) scale(1.03)' : 'translateX(0) scale(1)',
                    boxShadow: active ? `0 4px 20px ${hexToString(city.color)}50` : 'none'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{ 
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      <div style={{ 
                        width: 14, 
                        height: 14, 
                        borderRadius: '50%', 
                        background: hexToString(city.color), 
                        boxShadow: active ? `0 0 20px ${hexToString(city.color)}, 0 0 40px ${hexToString(city.color)}` : `0 0 10px ${hexToString(city.color)}`,
                        animation: active ? 'pulse 1.5s ease-in-out infinite' : 'none',
                        transition: 'all 0.3s ease'
                      }} />
                      {active && (
                        <div style={{
                          position: 'absolute',
                          width: 24,
                          height: 24,
                          borderRadius: '50%',
                          border: `2px solid ${hexToString(city.color)}`,
                          animation: 'ping 1s cubic-bezier(0, 0, 0.2, 1) infinite'
                        }} />
                      )}
                    </div>
                    <div>
                      <div style={{ 
                        color: active ? hexToString(city.color) : '#f3e8ff', 
                        fontWeight: 700,
                        fontSize: 15,
                        transition: 'color 0.3s ease'
                      }}>
                        {city.name}
                      </div>
                      <div style={{ 
                        color: active ? '#e9d5ff' : '#d8b4fe', 
                        fontSize: 12,
                        transition: 'color 0.3s ease'
                      }}>
                        {city.country}
                      </div>
                    </div>
                  </div>

                  <div style={{ 
                    color: hexToString(city.color), 
                    fontWeight: 700, 
                    background: active ? `${hexToString(city.color)}30` : 'rgba(255,255,255,0.05)', 
                    padding: '6px 10px', 
                    borderRadius: 8,
                    fontSize: 14,
                    minWidth: 30,
                    textAlign: 'center',
                    transition: 'all 0.3s ease'
                  }}>
                    {i + 1}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* CSS Animations */}
      <style>{`
        @keyframes tooltipFadeIn {
          from {
            opacity: 0;
            transform: translate(-50%, -100%) translateY(10px);
          }
          to {
            opacity: 1;
            transform: translate(-50%, -100%) translateY(0);
          }
        }
        @keyframes pulse {
          0%, 100% {
            transform: scale(1);
            opacity: 1;
          }
          50% {
            transform: scale(1.1);
            opacity: 0.8;
          }
        }
        @keyframes ping {
          0% {
            transform: scale(1);
            opacity: 1;
          }
          75%, 100% {
            transform: scale(2);
            opacity: 0;
          }
        }
      `}</style>
    </div>
  );
}
