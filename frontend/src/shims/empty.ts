// Stands in for a Node built-in that has no meaning in a browser and that no
// code path of the app reaches.
//
// `vm`: asn1.js (under the `crypto` polyfill MeshJS needs) asks for it inside
// a try/catch, to name the functions it generates, and falls back to plain
// ones without it.
export default {};
