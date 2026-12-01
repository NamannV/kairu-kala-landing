'use strict';

const { handleProfileAccess } = require('../lib/profile-service');

module.exports = async function handler(req, res) {
  return handleProfileAccess(req, res);
};
