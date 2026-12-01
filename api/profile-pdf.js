'use strict';

const { handleProfilePdf } = require('../lib/profile-service');

module.exports = async function handler(req, res) {
  return handleProfilePdf(req, res);
};
