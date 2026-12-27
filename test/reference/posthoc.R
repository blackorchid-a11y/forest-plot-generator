# Comparisons after ANOVA, Kruskal-Wallis and Friedman tests.
library(jsonlite)
suppressMessages({ library(multcomp); library(DescTools); library(dunn.test) })
sets <- list(
  equal = list(A = c(4.2, 5.1, 3.8, 6.0, 5.5, 4.9), B = c(6.3, 7.1, 5.9, 8.2, 7.7, 6.8), C = c(5.0, 4.4, 6.9, 5.8, 5.2, 6.1), D = c(9.1, 7.6, 10.4, 8.8, 9.9, 7.0)),
  unequal = list(A = c(10.2, 9.1, 11.4, 10.8, 9.9, 12.0, 10.1, 11.7, 9.4, 10.6), B = c(12.9, 9.8, 15.4, 11.1), C = c(11.0, 12.8, 10.7, 13.5, 12.2, 11.9, 14.1),
    D = c(16.3, 9.2, 14.4), E = c(10.9, 11.3, 9.7, 12.5, 10.0, 11.8, 9.9, 10.4, 12.1, 13.0, 11.6, 10.3)),
  tied = list(A = c(1, 2, 2, 3, 3, 4), B = c(2, 3, 3, 4, 5, 5), C = c(4, 4, 5, 6, 6, 7, 7))
)
# Dunnett by numerical integration of its definition: P(max |T| < q).
dunnettCdf <- function(q, lambda, df) {
  inner <- function(u) vapply(u, function(a) integrate(function(z) { v <- dnorm(z); for (l in lambda) v <- v * (pnorm((a + l * z) / sqrt(1 - l^2)) - pnorm((-a + l * z) / sqrt(1 - l^2))); v }, -9, 9, rel.tol = 1e-11, subdivisions = 500L)$value, 0)
  dens <- function(s) exp(log(2) + df / 2 * log(df / 2) - lgamma(df / 2) + (df - 1) * log(s) - df * s^2 / 2)
  hi <- sqrt(qchisq(1e-15, df, lower.tail = FALSE) / df)
  integrate(function(s) dens(s) * inner(q * s), 0, hi, rel.tol = 1e-10, subdivisions = 500L)$value
}
out <- lapply(sets, function(s) {
  y <- unlist(s, use.names = FALSE); g <- factor(rep(names(s), lengths(s))); n <- lengths(s); m <- sapply(s, mean); v <- sapply(s, var); k <- length(s); N <- length(y)
  fit <- aov(y ~ g); tk <- TukeyHSD(fit)$g; pairs <- t(combn(k, 2)); mse <- deviance(fit) / fit$df.residual
  gh <- t(apply(pairs, 1, function(p) { i <- p[2]; j <- p[1]; a <- v[i] / n[i]; b <- v[j] / n[j]; df <- (a + b)^2 / (a^2 / (n[i] - 1) + b^2 / (n[j] - 1)); se <- sqrt((a + b) / 2); d <- m[i] - m[j]
    c(d, d - qtukey(0.95, k, df) * se, d + qtukey(0.95, k, df) * se, ptukey(abs(d) / se, k, df, lower.tail = FALSE)) }))
  lambda <- sqrt(n[-1] / (n[-1] + n[1])); df <- N - k; t <- (m[-1] - m[1]) / sqrt(mse * (1 / n[-1] + 1 / n[1]))
  q <- uniroot(function(q) dunnettCdf(q, lambda, df) - 0.95, c(1, 6), tol = 1e-9)$root
  mc <- summary(glht(fit, linfct = mcp(g = "Dunnett")), test = adjusted("single-step", abseps = 1e-7, maxpts = 2e6))
  pt <- pairwise.t.test(y, g, "holm")$p.value; ptn <- pairwise.t.test(y, g, "none")$p.value; pwe <- pairwise.t.test(y, g, "bonferroni", pool.sd = FALSE)$p.value
  low <- function(x) x[lower.tri(x, diag = TRUE)]
  capture.output(d1 <- dunn.test(y, g, altp = TRUE, kw = FALSE, table = FALSE))
  # dunn.test's own Holm adjustment lets a larger P value end up smaller, so DunnTest's (p.adjust) is used.
  dt <- DunnTest(y, g, method = "bonferroni")[[1]]; dh <- DunnTest(y, g, method = "holm")[[1]]
  comp <- combn(names(s), 2, function(p) paste(p, collapse = " - "))
  at <- match(comp, d1$comparisons)
  list(groups = s, tukey = unname(tk), games = unname(gh), dunnett = list(q = q, t = unname(t), p = unname(1 - sapply(abs(t), dunnettCdf, lambda, df)), multcomp = as.numeric(mc$test$pvalues), desctools = unname(DunnettTest(y, g)[[1]][, 4])),
    pooledHolm = low(pt), pooled = low(ptn), welchBonferroni = low(pwe), dunnZ = d1$Z[at], dunnP = d1$altP[at], dunnHolm = unname(dh[, 2]), dunnBonferroni = unname(dt[, 2]))
})
# Friedman: rows are patients
blocks <- list(plain = matrix(c(5.4, 5.5, 5.55, 5.85, 5.7, 5.75, 5.2, 5.6, 5.5, 5.55, 5.5, 5.4, 5.9, 5.85, 5.7, 5.45, 5.55, 5.6, 5.4, 5.4, 5.35, 5.45, 5.5, 5.35), ncol = 3, byrow = TRUE),
  tied = matrix(c(1, 2, 2, 4, 2, 3, 3, 4, 1, 1, 3, 5, 2, 2, 2, 3, 1, 3, 4, 4, 2, 1, 3, 5, 1, 2, 4, 3), ncol = 4, byrow = TRUE))
fr <- lapply(blocks, function(m) {
  n <- nrow(m); k <- ncol(m); f <- friedman.test(m); r <- t(apply(m, 1, rank)); R <- colSums(r); pairs <- t(combn(k, 2))
  nem <- apply(pairs, 1, function(p) ptukey(abs(R[p[1]] - R[p[2]]) / n / sqrt(k * (k + 1) / (6 * n)) * sqrt(2), k, Inf, lower.tail = FALSE))
  se <- sqrt(2 * (n * sum(r^2) - sum(R^2)) / ((n - 1) * (k - 1)))
  con <- apply(pairs, 1, function(p) 2 * pt(-abs(R[p[1]] - R[p[2]]) / se, (n - 1) * (k - 1)))
  list(rows = m, chi2 = f$statistic[[1]], df = f$parameter[[1]], p = f$p.value, w = f$statistic[[1]] / (n * (k - 1)), nemenyi = nem, conover = con)
})
# qtukey() stops at about four decimals, and is 15% off for 20 groups with 2 df, so the quantiles are solved from the definition.
rangeCdf <- function(q, k, df) {
  inner <- function(u) vapply(u, function(a) k * integrate(function(z) dnorm(z) * (pnorm(z) - pnorm(z - a))^(k - 1), -9, 9 + min(a, 9), rel.tol = 1e-11, subdivisions = 500L)$value, 0)
  if (!is.finite(df)) return(inner(q))
  dens <- function(s) exp(log(2) + df / 2 * log(df / 2) - lgamma(df / 2) + (df - 1) * log(s) - df * s^2 / 2)
  integrate(function(s) dens(s) * inner(q * s), 0, sqrt(qchisq(1e-15, df, lower.tail = FALSE) / df), rel.tol = 1e-10, subdivisions = 500L)$value
}
solve2 <- function(p, k, df) { near <- qtukey(p, k, df); uniroot(function(q) rangeCdf(q, k, df) - p, near * c(0.6, 1.4), tol = 1e-10)$root }
qt <- apply(expand.grid(p = c(0.9, 0.95, 0.99), k = c(2, 3, 8, 20), df = c(2, 5.5, 20, Inf)), 1, function(r) list(p = r[[1]], k = r[[2]], df = if (is.finite(r[[3]])) r[[3]] else -1, q = solve2(r[[1]], r[[2]], r[[3]])))
cat(toJSON(list(oneWay = out, friedman = fr, tukeyQuantile = qt), auto_unbox = TRUE, digits = I(15)))
