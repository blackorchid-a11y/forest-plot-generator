# Tests and effect sizes for tables of counts: base R and DescTools.
suppressPackageStartupMessages({library(DescTools); library(jsonlite)})
# Rows are outcome categories, columns are groups.
tables <- list(
  trial = matrix(c(12, 88, 25, 75), 2), sparse = matrix(c(1, 9, 6, 4), 2), zero = matrix(c(0, 12, 5, 9), 2), large = matrix(c(480, 1520, 552, 1448), 2),
  ordinal = matrix(c(30, 22, 12, 6, 18, 20, 19, 13), 4), four = matrix(c(5, 2, 0, 3, 4, 1, 1, 3, 6, 2, 2, 5), 3), dose = matrix(c(4, 46, 8, 41, 13, 38, 17, 30), 2),
  wide = matrix(c(20, 15, 11, 14, 31, 22, 9, 18, 27), 3), even = matrix(c(10, 10, 10, 10), 2), agreement = matrix(c(20, 5, 3, 9, 14, 6, 2, 11, 30), 3)
)
test <- function(x) list(statistic = as.numeric(x$statistic), df = as.numeric(x$parameter), p = x$p.value)
one <- function(m) {
  k <- ncol(m); r <- nrow(m); long <- data.frame(row = rep(rep(seq_len(r), k), as.vector(m)), col = rep(rep(seq_len(k), each = r), as.vector(m)))
  out <- list(table = m, chi = suppressWarnings(test(chisq.test(m, correct = FALSE))), expected = suppressWarnings(chisq.test(m)$expected), fisher = fisher.test(m, workspace = 2e7)$p.value,
              cramer = suppressWarnings(CramerV(m)), linear = test(MHChisqTest(m)), kruskal = test(kruskal.test(long$row, long$col)))
  if (r == 2) {
    a <- suppressWarnings(CochranArmitageTest(m)); p <- suppressWarnings(prop.trend.test(m[1, ], colSums(m)))
    stopifnot(abs(as.numeric(a$statistic)^2 - as.numeric(p$statistic)) < 1e-9)
    out$trend <- list(z = as.numeric(a$statistic), p = a$p.value)
  }
  if (r == 2 && k == 2) {
    out$yates <- suppressWarnings(test(chisq.test(m)))
    n <- colSums(m); e <- m[1, ]
    d <- BinomDiffCI(e[1], n[1], e[2], n[2], method = "score")
    out$rd <- as.numeric(d)
    if (all(m > 0)) {
      rr <- (e[1] / n[1]) / (e[2] / n[2]); se <- sqrt(1 / e[1] - 1 / n[1] + 1 / e[2] - 1 / n[2])
      out$rr <- c(rr, rr * exp(c(-1, 1) * qnorm(0.975) * se))
      out$or <- as.numeric(OddsRatio(m, conf.level = 0.95, method = "wald"))
      out$or[2:3] <- out$or[1] * exp(c(-1, 1) * qnorm(0.975) * sqrt(sum(1 / m)))
    }
  }
  if (r == k) {
    out$mcnemar <- test(mcnemar.test(m, correct = FALSE))
    if (r == 2) {
      out$mcnemarCorrected <- test(mcnemar.test(m, correct = TRUE))
      out$mcnemarExact <- if (m[1, 2] + m[2, 1] > 0) binom.test(m[1, 2], m[1, 2] + m[2, 1])$p.value else 1
    }
  }
  if (k > 2) {
    pairs <- combn(k, 2)
    out$pairs <- list(chi = p.adjust(apply(pairs, 2, function(j) { s <- m[, j]; suppressWarnings(chisq.test(s[rowSums(s) > 0, ], correct = FALSE)$p.value) }), "holm"),
                      fisher = p.adjust(apply(pairs, 2, function(j) fisher.test(m[, j])$p.value), "holm"),
                      ordered = p.adjust(apply(pairs, 2, function(j) { s <- long[long$col %in% j, ]; kruskal.test(s$row, s$col)$p.value }), "holm"))
  }
  out
}
strata <- array(c(10, 40, 20, 30, 6, 24, 9, 21, 15, 10, 22, 8, 0, 5, 3, 7), c(2, 2, 4))
cmh <- function(correct) { x <- mantelhaen.test(strata, correct = correct); list(statistic = as.numeric(x$statistic), p = x$p.value, or = as.numeric(x$estimate), ci = as.numeric(x$conf.int)) }
paired <- matrix(c(1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 0), ncol = 3, byrow = TRUE)
big <- matrix(c(12, 9, 4, 6, 15, 7, 8, 3, 5, 11, 6, 9, 10, 2, 7, 8), 4)
cat(toJSON(list(tables = lapply(tables, one), cochranQ = c(list(data = paired), test(CochranQTest(paired))), cmh = list(tables = lapply(1:4, function(i) strata[, , i]), plain = cmh(FALSE), corrected = cmh(TRUE)),
  big = list(table = big, p = fisher.test(big, workspace = 2e8)$p.value)), auto_unbox = TRUE, digits = I(17), na = "null", matrix = "rowmajor"))
