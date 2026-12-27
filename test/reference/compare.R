# Two or more groups: t tests, rank tests, one-way ANOVA and their relatives.
library(jsonlite)
suppressMessages(library(DescTools))
set.seed(20)
two <- list(
  small = list(x = c(5.1, 6.3, 4.8, 7.9, 6.6, 5.7, 8.4), y = c(7.2, 9.1, 8.8, 6.9, 10.4, 9.7, 8.1, 11.3, 7.5)),
  tied = list(x = c(3, 4, 4, 5, 6, 6, 6, 8), y = c(5, 6, 7, 7, 8, 8, 9, 9, 10, 12)),
  tiny = list(x = c(1.2, 3.4), y = c(2.5, 4.1, 6.3)),
  large = list(x = round(rnorm(64, 50, 10), 3), y = round(rnorm(71, 54, 16), 3)),
  largeTied = list(x = round(rnorm(60, 12, 3)), y = round(rnorm(52, 13.5, 3)))
)
hl <- function(d) median(d)
t2 <- function(x, y, level, ...) {
  r <- t.test(x, y, conf.level = level, ...)
  list(t = r$statistic[[1]], df = r$parameter[[1]], p = r$p.value, low = r$conf.int[1], high = r$conf.int[2])
}
# DescTools' own interval stops its root search early, so it is solved again here.
dci <- function(t, df, k, level) {
  f <- function(target) uniroot(function(ncp) suppressWarnings(pt(t, df, ncp = ncp)) - target, c(-abs(t) - 12, abs(t) + 12), tol = 1e-13)$root * k
  c(f((1 + level) / 2), f((1 - level) / 2))
}
# wilcox.test() of R 4.6 uses exact P values with ties as well; before that it
# used the normal approximation, which is what the app does.
rank2 <- function(x, y, level) {
  exact <- length(x) < 50 && length(y) < 50 && !anyDuplicated(c(x, y))
  r <- wilcox.test(x, y, conf.int = TRUE, conf.level = level, exact = exact, tol.root = 1e-11)
  list(exact = exact, w = r$statistic[[1]], p = r$p.value, low = r$conf.int[1], high = r$conf.int[2], shift = hl(outer(x, y, "-")))
}
twoOut <- lapply(two, function(s) lapply(c(0.95, 0.9), function(level) {
  x <- s$x; y <- s$y; nx <- length(x); ny <- length(y)
  k <- sqrt(1 / nx + 1 / ny); st <- t2(x, y, level, var.equal = TRUE)
  ci <- dci(st$t, st$df, k, level)
  list(level = level, welch = t2(x, y, level), student = st, rank = rank2(x, y, level),
    d = CohenD(x, y)[[1]], dLow = ci[1], dHigh = ci[2], g = CohenD(x, y)[[1]] * exp(lgamma(st$df / 2) - log(sqrt(st$df / 2)) - lgamma((st$df - 1) / 2)))
}))
paired <- list(
  plain = list(x = c(141.2, 150.1, 138.7, 162.3, 155.8, 147.4, 139.9, 158.6, 149.3, 144.0), y = c(133.0, 148.6, 139.1, 151.2, 149.9, 140.7, 141.5, 146.3, 144.2, 141.4)),
  tied = list(x = c(5, 7, 6, 9, 8, 4, 6, 7, 8, 5, 9, 6), y = c(4, 7, 7, 6, 6, 4, 5, 5, 5, 6, 7, 4)),
  large = { b <- rnorm(60, 30, 6); list(x = round(b + rnorm(60, 1.5, 4), 3), y = round(b, 3)) }
)
pairedOut <- lapply(paired, function(s) {
  d <- s$x - s$y; n <- length(d); t <- t2(s$x, s$y, 0.95, paired = TRUE)
  exact <- n < 50 && !any(d == 0) && !anyDuplicated(round(abs(d), 9))
  dd <- round(d, 9)
  r <- wilcox.test(dd, conf.int = TRUE, exact = exact, tol.root = 1e-11)
  w <- outer(dd, dd, "+") / 2
  ci <- dci(t$t, t$df, 1 / sqrt(n), 0.95)
  list(t = t, dz = mean(d) / sd(d), dzLow = ci[1], dzHigh = ci[2],
    rank = list(exact = exact, v = r$statistic[[1]], p = r$p.value, low = r$conf.int[1], high = r$conf.int[2], shift = median(w[!lower.tri(w)])))
})
many <- list(
  a = list(c(4.2, 5.1, 3.8, 6.0, 5.5, 4.9), c(6.3, 7.1, 5.9, 8.2, 7.7, 6.8, 7.4, 6.1), c(5.0, 4.4, 6.9, 5.8, 5.2), c(9.1, 7.6, 10.4, 8.8, 9.9, 7.0, 12.3)),
  tied = list(c(1, 2, 2, 3, 3, 4), c(2, 3, 3, 4, 5, 5), c(4, 4, 5, 6, 6, 7, 7)),
  uneven = list(round(rnorm(4, 10, 1), 2), round(rnorm(25, 11, 4), 2), round(rnorm(11, 14, 2), 2))
)
manyOut <- lapply(many, function(s) {
  y <- unlist(s); g <- factor(rep(seq_along(s), lengths(s)))
  a <- anova(lm(y ~ g)); w <- oneway.test(y ~ g); k <- kruskal.test(y, g); l <- LeveneTest(y, g, center = "mean"); b <- LeveneTest(y, g, center = "median")
  N <- length(y); ms <- a[2, 3]
  list(anova = list(f = a[1, 4], df1 = a[1, 1], df2 = a[2, 1], p = a[1, 5], eta2 = a[1, 2] / sum(a[, 2]), omega2 = max(0, (a[1, 2] - a[1, 1] * ms) / (sum(a[, 2]) + ms))),
    welch = list(f = w$statistic[[1]], df1 = w$parameter[[1]], df2 = w$parameter[[2]], p = w$p.value),
    kruskal = list(h = k$statistic[[1]], df = k$parameter[[1]], p = k$p.value, epsilon2 = k$statistic[[1]] / (N - 1)),
    levene = list(f = l[1, 2], p = l[1, 3]), brown = list(f = b[1, 2], p = b[1, 3]))
})
sh <- list(c(1.1, 2.4, 2.9), c(3.1, 2.2, 5.9, 1.4), c(4.2, 5.1, 3.8, 6.0, 5.5, 4.9, 9.9), two$large$x, two$largeTied$y, round(rexp(40), 4), round(rlnorm(400), 4), c(2, 2, 2, 3))
shapiro <- lapply(sh, function(x) { r <- shapiro.test(x); list(x = x, w = r$statistic[[1]], p = r$p.value) })
counts <- list(
  wilcox = lapply(list(c(5, 7), c(20, 31), c(49, 49)), function(m) { q <- unique(round(seq(0, prod(m) / 2, length.out = 6))); list(m = m[1], n = m[2], q = q, p = pwilcox(q, m[1], m[2])) }),
  signrank = lapply(c(6, 21, 49), function(n) { q <- unique(round(seq(0, n * (n + 1) / 4, length.out = 6))); list(n = n, q = q, p = psignrank(q, n)) }))
nct <- apply(expand.grid(t = c(-1.5, 0.4, 3, 12), df = c(2, 9.5, 60), ncp = c(-1, 0, 2.5)), 1, function(r) list(t = r[[1]], df = r[[2]], ncp = r[[3]], p = suppressWarnings(pt(r[[1]], r[[2]], r[[3]]))))
cat(toJSON(list(two = Map(function(s, r) list(x = s$x, y = s$y, tests = r), two, twoOut), paired = Map(function(s, r) c(s, r), paired, pairedOut),
  many = Map(function(s, r) c(list(groups = s), r), many, manyOut), shapiro = shapiro, counts = counts, noncentralT = nct), auto_unbox = TRUE, digits = I(15)))
