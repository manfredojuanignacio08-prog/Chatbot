// La otra dirección de Quantum: quantum-probalo.pages.dev. Le pasa cada pedido, tal como llega, al Worker "quantum"
// (carpeta web/), que es el que hace todo. Así las dos direcciones comparten programa, cupo y arreglos.
export default {
  fetch: (request, env) => env.QUANTUM.fetch(request),
};
