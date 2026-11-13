'use strict';

/**
 * Astra 风格推理强度拖动滑块模块
 */

const fs = require('fs');
const path = require('path');

function getEffortSliderSource() {
  return fs.readFileSync(path.join(__dirname, 'effort-slider.js'), 'utf8');
}

module.exports = {
  getEffortSliderSource,
};
