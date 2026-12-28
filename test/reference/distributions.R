library(jsonlite)
# ptukey() is an approximation good to about 6 digits, so the studentised range
# is integrated directly instead.
rangeCdf <- function(q, k) sapply(q, function(qq)
  k * integrate(function(z) dnorm(z) * (pnorm(z) - pnorm(z - qq))^(k - 1), -Inf, Inf, rel.tol = 1e-12)$value)
tukey <- function(q, k, df) {
  density <- function(s) 2 * exp((df / 2) * log(df / 2) - lgamma(df / 2) + (df - 1) * log(s) - df * s^2 / 2)
  1 - integrate(function(s) density(s) * rangeCdf(q * s, k), 0, if (df > 50) 3 else Inf, rel.tol = 1e-10)$value
}
p <- c(1e-10, 0.001, 0.025, 0.2, 0.5, 0.7, 0.975, 0.9999)
out <- list(
  normalUpper = lapply(c(-6, -1.3, 0, 0.5, 1.96, 5, 12), function(z) list(z = z, p = pnorm(z, lower.tail = FALSE))),
  normalQuantile = lapply(p, function(x) list(p = x, z = qnorm(x))),
  chiSquareUpper = apply(expand.grid(x = c(0.01, 1, 7.3, 40, 300), df = c(1, 2, 9, 100)), 1, function(r)
    list(x = r[[1]], df = r[[2]], p = pchisq(r[[1]], r[[2]], lower.tail = FALSE))),
  chiSquareQuantile = apply(expand.grid(p = c(0.025, 0.5, 0.975), df = c(1, 4, 30)), 1, function(r)
    list(p = r[[1]], df = r[[2]], x = qchisq(r[[1]], r[[2]]))),
  tTwoSided = apply(expand.grid(t = c(-4, 0.3, 2.1, 9), df = c(1, 3, 12.7, 200)), 1, function(r)
    list(t = r[[1]], df = r[[2]], p = 2 * pt(-abs(r[[1]]), r[[2]]))),
  tQuantile = apply(expand.grid(p = c(0.9, 0.975, 0.9995), df = c(1, 2, 3, 7.5, 60)), 1, function(r)
    list(p = r[[1]], df = r[[2]], t = qt(r[[1]], r[[2]]))),
  fUpper = apply(expand.grid(f = c(0.2, 1, 3.7, 15), df1 = c(1, 3, 8), df2 = c(4, 22.4, 150)), 1, function(r)
    list(f = r[[1]], df1 = r[[2]], df2 = r[[3]], p = pf(r[[1]], r[[2]], r[[3]], lower.tail = FALSE))),
  betaQuantile = apply(expand.grid(p = c(0.025, 0.5, 0.975), a = c(0.5, 3, 40), b = c(1, 12)), 1, function(r)
    list(p = r[[1]], a = r[[2]], b = r[[3]], x = qbeta(r[[1]], r[[2]], r[[3]]))),
  tukeyUpper = apply(expand.grid(q = c(1, 3.5, 5, 7), k = c(2, 3, 6), df = c(3, 10, 27, 120)), 1, function(r)
    list(q = r[[1]], k = r[[2]], df = r[[3]], p = tukey(r[[1]], r[[2]], r[[3]])))
)
cat(toJSON(out, auto_unbox = TRUE, digits = I(17)))
