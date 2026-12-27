# cor.test, with intervals for rank correlations by hand: base R has none.
library(jsonlite)
set.seed(11)
sets <- list(
  tiny = list(x = c(1.2, 3.4, 2.2, 5.1), y = c(2, 3.1, 4, 6.2)),
  eight = list(x = c(2.1, 5.3, 1.1, 8.8, 6.4, 7.7, 3.9, 4.2), y = c(12, 9.5, 14.1, 6, 10.2, 4.4, 11, 8.1)),
  nine = list(x = 1:9, y = c(2, 1, 4, 3, 7, 5, 9, 6, 8)),
  fourteen = list(x = c(44, 51, 38, 60, 47, 55, 71, 49, 63, 58, 35, 66, 42, 53), y = c(118, 124, 121, 139, 116, 128, 141, 131, 129, 135, 112, 144, 120, 126)),
  ties = list(x = c(1, 2, 2, 3, 3, 3, 4, 5, 5, 6, 7, 7), y = c(3, 1, 4, 4, 5, 5, 6, 5, 8, 8, 7, 9)),
  perfect = list(x = 1:6, y = c(2, 4, 6, 8, 10, 12))
)
x <- round(rnorm(80, 50, 10), 2); sets$eighty <- list(x = x, y = round(0.4 * x + rnorm(80, 0, 9), 3))
x <- round(rnorm(1500), 4); sets$many <- list(x = x, y = round(0.1 * x + rnorm(1500), 4))
fisher <- function(r, se) if (is.finite(se)) tanh(atanh(r) + c(-1, 1) * qnorm(0.975) * se) else c(NA, NA)
out <- lapply(sets, function(s) {
  x <- s$x; y <- s$y; n <- length(x)
  p <- cor.test(x, y); r <- suppressWarnings(cor.test(x, y, method = "spearman")); k <- suppressWarnings(cor.test(x, y, method = "kendall"))
  rho <- as.numeric(r$estimate); tau <- as.numeric(k$estimate)
  list(x = x, y = y,
    pearson = list(r = as.numeric(p$estimate), t = as.numeric(p$statistic), df = as.numeric(p$parameter), p = p$p.value, ci = as.numeric(p$conf.int)),
    # Bonett & Wright 2000
    spearman = list(r = rho, p = r$p.value, ci = fisher(rho, sqrt((1 + rho^2 / 2) / (n - 3)))),
    # Fieller, Hartley & Pearson 1957
    kendall = list(r = tau, p = k$p.value, ci = if (n > 4) fisher(tau, sqrt(0.437 / (n - 4))) else c(NA, NA)))
})
# Partial correlation: correlate what is left after regression on the covariates.
s <- sets$eighty; a <- round(rnorm(80) + s$x / 20, 3); b <- round(runif(80), 3)
partial <- function(x, y, z) {
  r <- cor(resid(lm(x ~ z)), resid(lm(y ~ z))); df <- length(x) - 2 - ncol(z)
  list(r = r, df = df, p = 2 * pt(-abs(r * sqrt(df / (1 - r^2))), df), ci = tanh(atanh(r) + c(-1, 1) * qnorm(0.975) / sqrt(df - 1)))
}
out$partial <- list(a = a, b = b, one = partial(s$x, s$y, cbind(a)), two = partial(s$x, s$y, cbind(a, b)),
  spearman = partial(rank(s$x), rank(s$y), cbind(rank(a), rank(b))))
cat(toJSON(out, auto_unbox = TRUE, digits = I(17), na = "null"))
