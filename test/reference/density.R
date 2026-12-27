library(jsonlite)
set.seed(3)
sets <- list(small = c(4.2, 5.1, 3.8, 6.0, 5.5, 4.9, 9.9), skewed = round(rlnorm(60, 2, 0.6), 3), two = round(c(rnorm(80, 10, 1.5), rnorm(60, 17, 2)), 2), tied = round(rnorm(50, 6, 2)), flat = c(3, 3, 3, 3, 3, 4))
gauss <- function(x, at, h) sapply(at, function(a) mean(dnorm(a, x, h)))
cat(toJSON(lapply(sets, function(x) {
  at <- seq(min(x) - 1, max(x) + 1, length.out = 9); h <- bw.nrd0(x)
  sj <- tryCatch(bw.SJ(x, tol = 1e-12), error = function(e) -1)
  # density() bins the data first, which moves the curve by about 1 in 1000.
  dd <- density(x, n = 4096); stopifnot(max(abs(gauss(x, at, h) - approx(dd$x, dd$y, at, yleft = 0, yright = 0)$y)) < 3e-3 * max(dd$y))
  list(x = x, nrd0 = h, sj = sj, at = at, y = gauss(x, at, h))
}), auto_unbox = TRUE, digits = I(15)))
