// North-up equirectangular true-colour observation. Clouds and their shadows
// are recorded in the RGB image. Feather 1.2° into the surrounding atlas.
export const atlanticObservation = {
  file:'earth-orbit-atlantic',west:-85,east:-45,south:0,north:40,feather:1.2
} as const;
