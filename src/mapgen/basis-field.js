export const FIELD_TYPE = Object.freeze({ Radial: 0, Grid: 1 });

// Grid or radial field, combined with others to make the tensor field. Its
// weight falls off from the center over `size`, shaped by `decay`.
export class BasisField {
  constructor(centre, size, decay) { this._centre = centre.clone(); this._size = size; this._decay = decay; }
  get centre() { return this._centre.clone(); }
  // Its weight at a point, between (0 and 1)^decay. (Its tensor there is
  // getMatrix(point), a Tensor's matrix, which the caller must not change.)
  getTensorWeight(point) {
    const dx = point.x - this._centre.x, dy = point.y - this._centre.y, normDistanceToCentre = Math.sqrt(dx * dx + dy * dy) / this._size;
    // Stop (** 0) turning weight into 1, filling the domain even when outside 'size'
    if (this._decay === 0 && normDistanceToCentre >= 1) return 0;
    return Math.max(0, 1 - normDistanceToCentre) ** this._decay;
  }
}

export class Grid extends BasisField {
  #turned = null; #matrix = null;
  constructor(centre, size, decay, theta) { super(centre, size, decay); this._theta = theta; this.FIELD_TYPE = FIELD_TYPE.Grid; }
  // (the same everywhere: its sine and cosine are worked out once)
  getMatrix() {
    if (this.#turned !== this._theta) { this.#turned = this._theta; this.#matrix = [Math.cos(2 * this._theta), Math.sin(2 * this._theta)]; }
    return this.#matrix;
  }
}

export class Radial extends BasisField {
  constructor(centre, size, decay) { super(centre, size, decay); this.FIELD_TYPE = FIELD_TYPE.Radial; }
  getMatrix(point) {
    const x = point.x - this._centre.x, y = point.y - this._centre.y;
    return [y ** 2 - x ** 2, -2 * x * y];
  }
}
