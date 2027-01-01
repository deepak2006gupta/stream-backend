// Forward rejected controller promises to Express error handling.
const asyncHandler = (asyncFn) => (req, res, next) => {
  Promise.resolve(asyncFn(req, res, next)).catch(next);
};

export { asyncHandler };
