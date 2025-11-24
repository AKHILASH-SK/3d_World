import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export default function Globe() {
  const mountRef = useRef(null);

  useEffect(() => {
    if (!mountRef.current) return;

    const width = mountRef.current.clientWidth;
    const height = mountRef.current.clientHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020207);
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.z = 2.5;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setClearColor(0x020207, 1);
    mountRef.current.appendChild(renderer.domElement);

    const light1 = new THREE.PointLight(0xffffff, 1.5);
    light1.position.set(5, 3, 5);
    scene.add(light1);

    const light2 = new THREE.PointLight(0xffffff, 0.8);
    light2.position.set(-5, -3, -5);
    scene.add(light2);

    const ambientLight = new THREE.AmbientLight(0x444444);
    scene.add(ambientLight);

    const canvas = renderer.domElement;
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.rotateSpeed = 0.5;
    controls.autoRotate = false;

    const R = 1;
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(R, 64, 64),
      new THREE.MeshPhongMaterial({
        color: 0x1a4d6d,
        shininess: 30,
        emissive: 0x0d2633,
      })
    );
    earth.visible = false;
    scene.add(earth);

    let globeReady = false;

    function latLonToXYZ(lat, lon, radius = R + 0.02) {
      const phi = (90 - lat) * (Math.PI / 180);
      const theta = (lon + 180) * (Math.PI / 180);

      return new THREE.Vector3(
        -radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.cos(phi),
        radius * Math.sin(phi) * Math.sin(theta)
      );
    }

    const lineSegments = [];

    fetch("https://raw.githubusercontent.com/datasets/geo-countries/master/data/countries.geojson")
      .then((res) => res.json())
      .then((json) => {
        json.features.forEach((feature) => {
          const { type, coordinates } = feature.geometry;

          if (type === "Polygon") {
            coordinates.forEach((ring) => {
              processRing(ring);
            });
          }

          if (type === "MultiPolygon") {
            coordinates.forEach((polygon) => {
              polygon.forEach((ring) => {
                processRing(ring);
              });
            });
          }
        });

        createMergedGeometry();
        createCountryFills();
        earth.visible = true;
        globeReady = true;
      });

    function processRing(ring) {
      const points = ring.map(([lon, lat]) => latLonToXYZ(lat, lon));
      if (points.length < 2) return;
      lineSegments.push(points);
    }

    function createMergedGeometry() {
      const positions = [];
      const indices = [];
      let vertexIndex = 0;

      lineSegments.forEach((points) => {
        const startIndex = vertexIndex;
        points.forEach((point) => {
          positions.push(point.x, point.y, point.z);
          vertexIndex++;
        });

        for (let i = startIndex; i < vertexIndex - 1; i++) {
          indices.push(i, i + 1);
        }
        indices.push(vertexIndex - 1, startIndex);
      });

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(positions), 3));
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));

      const material = new THREE.LineBasicMaterial({
        color: 0x00ffcc,
        linewidth: 1,
        fog: false,
      });

      const lines = new THREE.LineSegments(geometry, material);
      scene.add(lines);
    }

    function createCountryFills() {
      lineSegments.forEach((points, index) => {
        if (points.length < 3) return;

        try {
          const geometry = new THREE.BufferGeometry();
          const positions = [];
          const indices = [];

          points.forEach((point) => {
            positions.push(point.x, point.y, point.z);
          });

          const numPoints = points.length;
          
          for (let i = 1; i < numPoints - 1; i++) {
            indices.push(0, i, i + 1);
          }

          geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(positions), 3));
          geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
          geometry.computeVertexNormals();

          const greenVariation = 0x3d8d3d + Math.floor(Math.random() * 0x004500);
          const material = new THREE.MeshPhongMaterial({
            color: greenVariation,
            side: THREE.DoubleSide,
            emissive: 0x1a4d1a,
            shininess: 25,
            flatShading: false,
            transparent: false,
          });

          const mesh = new THREE.Mesh(geometry, material);
          scene.add(mesh);
        } catch (e) {
          // Skip if geometry fails
        }
      });
    }

    let rotationSpeed = 0;
    let lastX = 0;
    let isMouseDown = false;

    const onMouseDown = (e) => {
      isMouseDown = true;
      lastX = e.clientX;
    };

    const onMouseMove = (e) => {
      if (!isMouseDown) return;
      
      const currentX = e.clientX;
      const deltaX = currentX - lastX;
      rotationSpeed = deltaX * 0.015;
      lastX = currentX;
      earth.rotation.y += rotationSpeed;
    };

    const onMouseUp = () => {
      isMouseDown = false;
      rotationSpeed = 0;
    };

    renderer.domElement.addEventListener("mousedown", onMouseDown);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);

    function animate() {
      requestAnimationFrame(animate);

      earth.rotation.y += 0.0008;
      controls.update();

      renderer.render(scene, camera);
    }
    animate();

    const handleResize = () => {
      const newWidth = mountRef.current.clientWidth;
      const newHeight = mountRef.current.clientHeight;
      camera.aspect = newWidth / newHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(newWidth, newHeight);
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      if (mountRef.current && renderer.domElement.parentNode === mountRef.current) {
        mountRef.current.removeChild(renderer.domElement);
      }
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      style={{
        width: "100vw",
        height: "100vh",
        margin: 0,
        padding: 0,
        overflow: "hidden",
      }}
    />
  );
}
